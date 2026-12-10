/**
 * @file unwrapTtiMessage.js
 * @description Entpackt eingehende The Things Industries (TTI) MQTT-, Webhook- und
 * Event-Wrapper-Payloads in ein einheitliches Zwischenformat fuer die Weiterverarbeitung.
 */

/**
 * Waehlt aus allen empfangenden LoRaWAN-Gateways das Gateway mit der besten Signalqualitaet aus.
 * Primaerkriterium ist der hoechste RSSI-Wert, bei Gleichstand der hoehere SNR-Wert.
 *
 * @param {Array<object>} rxMetadata Empfangsmetadaten aus TTI
 * @returns {{ rssi: number|undefined, snr: number|undefined, receivingGatewayId: string|undefined }}
 */
function extractBestGatewayMetrics(rxMetadata) {
  if (!Array.isArray(rxMetadata) || rxMetadata.length === 0) {
    return {
      rssi: undefined,
      snr: undefined,
      receivingGatewayId: undefined
    };
  }

  let bestGateway = null;
  let bestRssi = -Infinity;
  let bestSnr = -Infinity;

  for (const entry of rxMetadata) {
    if (!entry || typeof entry !== 'object') {
      continue;
    }

    const rssi = typeof entry.rssi === 'number' && Number.isFinite(entry.rssi)
      ? entry.rssi
      : (typeof entry.channel_rssi === 'number' && Number.isFinite(entry.channel_rssi) ? entry.channel_rssi : -Infinity);
    const snr = typeof entry.snr === 'number' && Number.isFinite(entry.snr) ? entry.snr : -Infinity;

    if (bestGateway === null || rssi > bestRssi || (rssi === bestRssi && snr > bestSnr)) {
      bestGateway = entry;
      bestRssi = rssi;
      bestSnr = snr;
    }
  }

  if (!bestGateway) {
    return {
      rssi: undefined,
      snr: undefined,
      receivingGatewayId: undefined
    };
  }

  return {
    rssi: Number.isFinite(bestRssi) ? bestRssi : undefined,
    snr: Number.isFinite(bestSnr) ? bestSnr : undefined,
    receivingGatewayId: bestGateway.gateway_ids && typeof bestGateway.gateway_ids.gateway_id === 'string'
      ? bestGateway.gateway_ids.gateway_id
      : undefined
  };
}

/**
 * Entpackt sowohl direkte TTI-ApplicationUp-Nachrichten (MQTT/Webhook) als auch
 * TTI-Live-Event-Wrapper (wie in Projektbeschreibung/Beispiele/vicki_payload_1..3.json).
 *
 * @param {string|object} rawInput Rohdaten aus MQTT, HTTP oder Inject-Node
 * @returns {object} Ergebnisobjekt mit { ok: true, data: ... } oder { ok: false, errorCode, errorMessage, ... }
 */
function unwrapTtiMessage(rawInput) {
  let parsedPayload = rawInput;

  // Zeichenketten (z. B. rohes MQTT-JSON) sicher parsen
  if (typeof rawInput === 'string') {
    const trimmed = rawInput.trim();
    if (!trimmed) {
      return {
        ok: false,
        stage: 'unwrap',
        errorCode: 'EMPTY_PAYLOAD',
        errorMessage: 'Eingehender Payload ist leer (leerer Text).',
        deviceId: null,
        rawPayload: rawInput
      };
    }
    try {
      parsedPayload = JSON.parse(trimmed);
    } catch (parseError) {
      return {
        ok: false,
        stage: 'unwrap',
        errorCode: 'INVALID_JSON',
        errorMessage: `Payload konnte nicht als gueltiges JSON geparst werden: ${parseError.message}`,
        deviceId: null,
        rawPayload: rawInput
      };
    }
  }

  if (!parsedPayload || typeof parsedPayload !== 'object' || Array.isArray(parsedPayload)) {
    return {
      ok: false,
      stage: 'unwrap',
      errorCode: 'INVALID_PAYLOAD_FORMAT',
      errorMessage: 'Eingehender Payload ist kein gueltiges JSON-Objekt.',
      deviceId: null,
      rawPayload: rawInput
    };
  }

  // Pruefen, ob die Nachricht im TTI-Event-Wrapper (root.data + root.identifiers) steckt
  const isEventWrapper = parsedPayload.data && typeof parsedPayload.data === 'object';
  const eventData = isEventWrapper ? parsedPayload.data : parsedPayload;
  const wrapperIdentifierDeviceIds = Array.isArray(parsedPayload.identifiers) && parsedPayload.identifiers[0]
    ? parsedPayload.identifiers[0].device_ids
    : null;

  // Geraete-IDs koennen je nach TTI-Endpunkt an unterschiedlichen Stellen liegen
  const endDeviceIds =
    (eventData && eventData.end_device_ids) ||
    parsedPayload.end_device_ids ||
    wrapperIdentifierDeviceIds ||
    {};

  const deviceId = typeof endDeviceIds.device_id === 'string' && endDeviceIds.device_id.trim() !== ''
    ? endDeviceIds.device_id.trim()
    : null;
  const deviceEui = typeof endDeviceIds.dev_eui === 'string' && endDeviceIds.dev_eui.trim() !== ''
    ? endDeviceIds.dev_eui.trim().toUpperCase()
    : undefined;
  const applicationId = endDeviceIds.application_ids && typeof endDeviceIds.application_ids.application_id === 'string'
    ? endDeviceIds.application_ids.application_id.trim()
    : undefined;

  if (!deviceId) {
    return {
      ok: false,
      stage: 'unwrap',
      errorCode: 'MISSING_DEVICE_ID',
      errorMessage: 'Im TTI-Payload fehlt die Geraete-Kennung (end_device_ids.device_id).',
      deviceId: null,
      rawPayload: parsedPayload
    };
  }

  // TTI "as.up.normalized.forward" liefert nur uplink_normalized (ohne herstellerspezifische Felder)
  if (!eventData.uplink_message && !eventData.decoded_payload && eventData.uplink_normalized) {
    return {
      ok: false,
      stage: 'unwrap',
      errorCode: 'MISSING_DECODED_PAYLOAD',
      errorMessage:
        'Payload enthaelt nur uplink_normalized (as.up.normalized.forward) ohne decoded_payload. ' +
        'Bitte das normale Uplink-Topic (/up) bzw. ApplicationUp verwenden, damit Ventilposition, ' +
        'Solltemperatur, Kindersicherung und Fehlerflags verfuegbar sind.',
      deviceId,
      rawPayload: parsedPayload
    };
  }

  // Bei ApplicationUp liegt alles unter uplink_message; bei ApplicationUplink direkt auf eventData
  const uplinkMessage = (eventData.uplink_message && typeof eventData.uplink_message === 'object')
    ? eventData.uplink_message
    : eventData;

  const decoderErrors = Array.isArray(uplinkMessage.decoded_payload_errors)
    ? uplinkMessage.decoded_payload_errors
    : (Array.isArray(uplinkMessage.errors) ? uplinkMessage.errors : []);

  if (decoderErrors.length > 0) {
    return {
      ok: false,
      stage: 'unwrap',
      errorCode: 'TTI_DECODER_ERROR',
      errorMessage: `TTI Payload-Decoder meldet Fehler: ${decoderErrors.join('; ')}`,
      deviceId,
      details: { decoderErrors },
      rawPayload: parsedPayload
    };
  }

  const decodedPayload = uplinkMessage.decoded_payload;
  if (!decodedPayload || typeof decodedPayload !== 'object' || Array.isArray(decodedPayload) || Object.keys(decodedPayload).length === 0) {
    return {
      ok: false,
      stage: 'unwrap',
      errorCode: 'MISSING_DECODED_PAYLOAD',
      errorMessage: 'Im TTI-Uplink fehlt ein gueltiges decoded_payload-Objekt oder es ist leer.',
      deviceId,
      rawPayload: parsedPayload
    };
  }

  const gatewayMetrics = extractBestGatewayMetrics(uplinkMessage.rx_metadata);
  const loraSettings = uplinkMessage.settings &&
    uplinkMessage.settings.data_rate &&
    uplinkMessage.settings.data_rate.lora
    ? uplinkMessage.settings.data_rate.lora
    : null;

  const spreadingFactor = loraSettings && typeof loraSettings.spreading_factor === 'number'
    ? loraSettings.spreading_factor
    : undefined;

  const receivedAt =
    (typeof uplinkMessage.received_at === 'string' && uplinkMessage.received_at) ||
    (typeof eventData.received_at === 'string' && eventData.received_at) ||
    (typeof parsedPayload.received_at === 'string' && parsedPayload.received_at) ||
    (typeof parsedPayload.time === 'string' && parsedPayload.time) ||
    new Date().toISOString();

  const decoderWarnings = Array.isArray(uplinkMessage.decoded_payload_warnings)
    ? uplinkMessage.decoded_payload_warnings.slice()
    : [];

  return {
    ok: true,
    data: {
      deviceId,
      deviceEui,
      applicationId,
      receivedAt,
      fPort: typeof uplinkMessage.f_port === 'number' ? uplinkMessage.f_port : undefined,
      frameCounter: typeof uplinkMessage.f_cnt === 'number' ? uplinkMessage.f_cnt : undefined,
      frmPayload: typeof uplinkMessage.frm_payload === 'string' ? uplinkMessage.frm_payload : undefined,
      decodedPayload,
      decodedPayloadWarnings: decoderWarnings,
      versionIds: uplinkMessage.version_ids && typeof uplinkMessage.version_ids === 'object'
        ? uplinkMessage.version_ids
        : {},
      rssi: gatewayMetrics.rssi,
      snr: gatewayMetrics.snr,
      receivingGatewayId: gatewayMetrics.receivingGatewayId,
      spreadingFactor,
      rawPayload: parsedPayload
    }
  };
}

module.exports = {
  unwrapTtiMessage,
  extractBestGatewayMetrics
};
