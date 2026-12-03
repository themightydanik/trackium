import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

export async function migrate(pool) {
  const migrations = [
    '001_telemetry.sql',
    '002_cargo.sql',
    '003_proofs.sql',
    '004_publisher_safety.sql', '005_native_android.sql', '006_aovx_device_enrollment.sql', '007_aovx_telemetry_ingestion.sql',
    '008_managed_customers.sql',
    '009_cargo_notifications.sql',
    '010_integritas_proofs.sql',
    '011_customer_accounts.sql',
    '012_customer_mail_delivery.sql',
    '013_customer_demo.sql',
    '014_customer_demo_username.sql',
    '015_customer_physical_pilot.sql',
    '016_aovx_custody_transfer.sql',
    '017_shipment_road_routes.sql',
    '018_device_activation.sql',
    '019_core_device_access.sql',
    '020_shipment_workspace.sql',
    '021_shipment_creation_replay.sql',
    '022_shipment_assignments.sql',
    '023_shipment_operations.sql',
    '024_shipment_completion.sql',
    '025_shipment_timeline_indexes.sql',
    '026_aovx_radio_resolution.sql',
    '027_aovx_cell_freshness.sql',
    '028_core_company_pairing.sql',
    '029_core_company_owner.sql'
  ];
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(731824901)');
    await client.query(`CREATE TABLE IF NOT EXISTS gateway_schema_migrations (
      version INTEGER PRIMARY KEY, checksum TEXT NOT NULL, applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
    for (const [index, name] of migrations.entries()) {
      const version = index + 1;
      const sql = await readFile(new URL('../../migrations/' + name, import.meta.url), 'utf8');
      const checksum = createHash('sha256').update(sql).digest('hex');
      const previous = await client.query(
        'SELECT checksum FROM gateway_schema_migrations WHERE version=$1',
        [version]
      );
      if (previous.rowCount) {
        if (previous.rows[0].checksum !== checksum)
          throw new Error('telemetry migration checksum mismatch');
      } else {
        await client.query(sql);
        await client.query(
          'INSERT INTO gateway_schema_migrations(version,checksum) VALUES($1,$2)',
          [version, checksum]
        );
      }
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
