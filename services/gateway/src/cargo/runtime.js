import { transaction } from './shared.js';
import { createCoreDeviceAccess } from './core-device-access.js';
import { createCustomerMail, startCustomerMail } from './customer-mail.js';
import { createCoreCompanyPairing } from './core-company-pairing.js';
import { createAccounts } from './accounts.js';
import { createNativeSessions } from './native-session.js';
import { createIntegritas, startIntegritasWorker } from '../proofs/integritas.js';
import { createProofService, startProofWorker } from '../proofs/service.js';
import { createGateway } from '../gateway.js';
import { initialize, persistPacket } from '../journal.js';
import { createAovxObservations } from '../aovx/observations.js';
import { createUnwiredProvider } from '../aovx/unwired-provider.js';
import { createRadioResolution, radioPositionHistory } from '../aovx/radio-resolution.js';
import { createAovxIngestion } from '../aovx/ingestion.js';
import { migrate } from '../telemetry/migrate.js';
import { createTelemetryService } from '../telemetry/service.js';
import { createTelemetryApi } from '../telemetry/api.js';
import { createNotifications, startNotificationWorker } from './notifications.js';
import { createShipmentService } from './shipments.js';
import { createSimulator, startWorker } from './simulator.js';
import { createPairing, publicOrigin } from './pairing.js';
import { createRouteRevisions } from '../routing/revisions.js';
import { createRouting } from '../routing/service.js';
import { createGeocoding } from './geocoding.js';
import { createCargoApi } from './api.js';
import { createWebHandler } from './web.js';
import { createIngressGuard } from '../ingress.js';
import { diagnosePortConflict } from '../port-diagnostics.js';

export function createRuntime(
  pool,
  config,
  { worker = true, logger = console, proofDependencies, accountMailFetch, radioProvider } = {}
) {
  publicOrigin(config.publicOrigin);
  const routing = createRouting(config.routing, pool, logger);
  const shipments = createShipmentService(pool);
  const telemetry = createTelemetryService(pool, { onEvent: shipments.onTelemetry });
  const coreCompany = config.coreCompanyPairingEnabled
    ? createCoreCompanyPairing(pool, config) : null;
  const simulator = createSimulator(pool, shipments, { enabled: config.simulatorEnabled });
  const pairing = createPairing(pool, config);
  const mail = config.customerMail ? createCustomerMail(pool, config.customerMail, accountMailFetch) : null;
  const accounts = mail || config.demoEnabled ? createAccounts(pool, config, pairing, telemetry, mail) : null;
  let stopMail = async () => {};
  const proofs = createProofService(pool, config.proofs, proofDependencies);
  const aovxObservations = createAovxObservations(pool);
  const radioEnabled = config.aovxRadioResolutionEnabled === true;
  const provider = radioProvider ?? (config.aovxUnwiredToken && createUnwiredProvider(config.aovxUnwiredToken));
  if (radioEnabled && (!worker || !provider || !/^[a-z0-9_-]{1,32}$/.test(provider.id ?? '') ||
      typeof provider.resolve !== 'function'))
    throw new Error('AOVX radio resolution requires an approved provider adapter and background worker');
  const radio = radioEnabled ? createRadioResolution(pool, provider, logger, config.aovxRadioMethod, config.aovxRadioLteProfile, config.aovxRadioAllowUntimedCell) : null;
  const radioHistory = radio && ((tenant, device, limit, currentFirst, cellOnly) =>
    radioPositionHistory(pool, tenant, device, limit, currentFirst, cellOnly));
  const aovxIngestion = createAovxIngestion(pool, { logger, onEvent: shipments.onTelemetry,
    radioResolutionEnabled: radioEnabled, radioMethod: config.aovxRadioMethod,
    radioLteProfile: config.aovxRadioLteProfile, allowUntimedCell: config.aovxRadioAllowUntimedCell });
  const integritas = config.integritasMode === 'test' ? createIntegritas(pool) : null;
  let stopIntegritas = async () => {};
  const notifications = config.localNotificationsEnabled ? createNotifications(pool) : null;
  let stopNotifications = async () => {};
  let stopProofWorker = async () => {};
  const native = createNativeSessions(pool, config);
  const authenticate = async (req) =>
    req.headers['x-trackium-core-session'] !== undefined && coreCompany
      ? coreCompany.authenticate(req)
      : req.headers.authorization?.startsWith('Bearer trk_native_')
      ? native.authenticate(req)
      : req.headers.authorization
        ? telemetry.authenticate(req.headers.authorization)
        : (req.headers['x-trackium-workspace'] !== 'pairing' &&
          await accounts?.session(req, !['GET', 'HEAD'].includes(req.method))) ||
          pairing.authenticate(req, !['GET', 'HEAD'].includes(req.method));
  const telemetryApi = createTelemetryApi(telemetry, {
    fixturesEnabled: config.fixturesEnabled,
    radioHistory,
    authenticate,
    logger
  });
  let stopWorker = async () => {};
  let gateway;
  const aovxConfigQuery = (deviceIdBcd) => gateway.queryAovxConfiguration(deviceIdBcd);
  const aovxGnssEnable = (deviceIdBcd) => gateway.enableAovxGnss(deviceIdBcd);
  gateway = createGateway({
    config,
    ingressGuard: (config.railwayTest || config.railwayHttps) ? createIngressGuard(config) : undefined,
    logger,
    journal: {
      async initialize() {
        const checkpoint = async (phase) => {
          // Port 0 asks the OS for an ephemeral port and is used by integration
          // tests; it is not a fixed listener target worth inspecting.
          if (config.tcpEnabled === false || !Number.isInteger(config.tcpPort) || config.tcpPort <= 0)
            return;
          try {
            const report = await diagnosePortConflict(config.tcpPort);
            (logger.info ?? console.info).call(logger, 'tcp port runtime checkpoint:', JSON.stringify({ ...report, phase }));
          } catch (err) {
            (logger.warn ?? console.warn).call(logger, 'tcp port runtime checkpoint unavailable:', phase, err.message);
          }
        };
        await checkpoint('journal_initialize_started');
        await initialize(pool);
        await migrate(pool);
        await mail?.initialize();
        await proofs.initialize();
        await checkpoint('database_and_proof_initialization_complete');
        if (worker) aovxIngestion.start();
        radio?.start();
        if (worker && config.customerMail?.provider === 'resend') stopMail = startCustomerMail(mail, logger);
        if (worker && config.proofs?.mode !== 'disabled')
          stopProofWorker = startProofWorker(proofs, logger);
        if (worker && integritas) stopIntegritas = startIntegritasWorker(integritas, logger);
        if (worker && notifications) stopNotifications = startNotificationWorker(notifications, logger);
        if (worker && config.simulatorEnabled) stopWorker = startWorker(simulator, logger);
        await checkpoint('background_workers_started');
      },
      persistPacket: (packet, { durable } = {}) => {
        if (!durable) return persistPacket(packet, pool);
        return transaction(pool, null, async client => {
          await client.query("SET LOCAL synchronous_commit = 'on'");
          return persistPacket(packet, client);
        });
      },
      async afterPersist(packet, stored) {
        if (packet.aovx?.messageId === 0x0200) {
          try { return await aovxIngestion.processPacket(stored.id); }
          catch (error) { logger.error?.('AOVX telemetry processing deferred:', error.message); }
        }
      },
      checkReady: () => pool.query('SELECT 1'),
      checkRoutingReady: routing?.checkReady,
      async close() {
        await Promise.all([stopWorker(), stopProofWorker(), stopNotifications(), stopIntegritas(), stopMail(), aovxIngestion.stop(), radio?.stop()]);
        await pool.end();
      }
    },
    requestHandler: createCargoApi({
      pool,
      accounts,
      coreCompany,
      coreDevices: config.coreDeviceAccessEnabled ? createCoreDeviceAccess(pool,config,telemetry,routing,
        radioHistory) : null,
      aovxConfigQuery,
      aovxGnssEnable,
      telemetry,
      authenticate,
      native,
      proofs,
      integritas,
      shipments,
      simulator,
      notifications,
      pairing,
      aovxObservations,
      config,
      telemetryApi,
      routing,
      geocoding: createGeocoding(config.geocodingKey,pool),
      roadRoutes: createRouteRevisions(pool, routing),
      logger
    }),
    assetHandler: createWebHandler(config)
  });
  return { gateway, shipments, telemetry, simulator, pairing, proofs, native, aovxObservations, aovxIngestion };
}
