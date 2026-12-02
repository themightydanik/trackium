import {encodeAovxFrame} from '../../src/aovx/frame.js';
import {persistPacket} from '../../src/journal.js';

export const cellTestProvider = {
  id:'test',
  async resolve() { throw new Error('Native read fixtures must not call a provider'); }
};
export const cellEstimate = {
  source:'cell',trust:'unverified',latitude:49,longitude:18,accuracy_m:900
};

export async function seedNativeCell(db, ingestion, tenant, device, identifier) {
  const payload = encodeAovxFrame({messageId:512,deviceIdBcd:Buffer.from(identifier,'hex'),
    sequenceNumber:1,body:Buffer.alloc(40)});
  const packet = await persistPacket({payload,aovx:{messageId:512,deviceIdBcd:identifier}},db);
  const {eventId} = await ingestion.processPacket(packet.id);
  const {rows:[binding]} = await db.query(
    'SELECT id FROM telemetry_aovx_device_bindings WHERE tenant_id=$1 AND device_id=$2 AND state=\'active\'',
    [tenant,device]);
  await db.query(`INSERT INTO telemetry_aovx_radio_resolution
    (packet_id,binding_id,measured_at,received_at,finished_at,status,provider,position)
    VALUES($1,$2,NULL,now()-interval '10 minutes',now()-interval '9 minutes','resolved','test',$3)`,
    [packet.id,binding.id,cellEstimate]);
  // Populate the bounded read surface with synthetic outcomes, without starting outbound work.
  await db.query(`WITH packets AS (
      INSERT INTO gateway_packets(transport,raw_payload,sha256,aovx_processing_state)
      SELECT 'tcp',decode('00','hex'),repeat('0',64),'processed' FROM generate_series(1,51)
      RETURNING id
    ), links AS (
      INSERT INTO telemetry_aovx_packet_events(packet_id,tenant_id,device_id,event_id)
      SELECT id,$1,$2,$3 FROM packets RETURNING packet_id
    )
    INSERT INTO telemetry_aovx_radio_resolution
      (packet_id,binding_id,measured_at,received_at,finished_at,status,provider,failure)
    SELECT packet_id,$4,now(),now(),now(),'unresolved','test','provider_no_matches' FROM links`,
    [tenant,device,eventId,binding.id]);
  return String(packet.id);
}
