/*
 * Web Bluetooth adapter for up to 5 ESP32 Judo buzzers with Auto-Reconnect,
 * Battery Status, LED Control & Color Config.
 */
((root, factory) => {
  const api = factory(root);
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, (root) => {
  const MAX_SLOTS = 5;
  const SERVICE_UUID = "8b7e1000-1234-4567-890a-bcdef0123456";
  const CHARACTERISTIC_UUID = "8b7e1001-1234-4567-890a-bcdef0123456";
  const LED_CHAR_UUID = "8b7e1002-1234-4567-890a-bcdef0123456";
  const COLOR_CHAR_UUID = "8b7e1003-1234-4567-890a-bcdef0123456";
  const BATTERY_SERVICE_UUID = 0x180F;
  const BATTERY_CHAR_UUID = 0x2A19;

  const textEncoder = new TextEncoder();
  const textDecoder = new TextDecoder();

  function createEmptySlot(manualDisconnect = false) {
    return {
      device: null,
      server: null,
      characteristic: null,
      ledCharacteristic: null,
      colorCharacteristic: null,
      wasPressed: false,
      listener: null,
      disconnectListener: null,
      manualDisconnect,
      reconnectTimer: null
    };
  }

  const slots = Array.from({ length: MAX_SLOTS }, () => createEmptySlot(false));
  const handlers = { event: () => {}, status: () => {}, battery: () => {} };

  function getSlot(index) {
    if (!Number.isInteger(index) || index < 1 || index > MAX_SLOTS) {
      return null;
    }
    return slots[index - 1];
  }

  function status(index, message, connected) {
    handlers.status(index, message, connected);
  }

  function updateBattery(index, level) {
    handlers.battery(index, level);
  }

  function parseButtonEvent(value) {
    let raw = "";
    try {
      raw = textDecoder.decode(value).trim().toLowerCase();
    } catch {
      raw = "";
    }
    if (!raw && value && typeof value.byteLength === "number" && value.byteLength > 0 && typeof value.getUint8 === "function") {
      raw = String(value.getUint8(0));
    }
    if (raw.startsWith("{")) {
      try {
        const obj = JSON.parse(raw);
        const v = String(obj.event ?? obj.type ?? obj.state ?? obj.button ?? "").toLowerCase();
        if (obj.pressed === true || ["press", "pressed", "down", "click", "clicked", "button_pressed"].includes(v)) {
          return "press";
        }
        if (obj.pressed === false || ["release", "released", "up"].includes(v)) {
          return "release";
        }
      } catch {}
    }
    if (["1", "true", "press", "pressed", "down", "click", "clicked", "button_pressed", "taster gedrueckt", "taster gedrückt"].includes(raw)) {
      return "press";
    }
    if (["0", "false", "release", "released", "up", "taster losgelassen"].includes(raw)) {
      return "release";
    }
    if (raw.includes("gedrueckt") || raw.includes("gedrückt") || raw.includes("pressed")) {
      return "press";
    }
    if (raw.includes("losgelassen") || raw.includes("released")) {
      return "release";
    }
    return null;
  }

  function onNotification(index, event) {
    const slot = getSlot(index);
    if (!slot) return;
    const action = parseButtonEvent(event.target.value);
    if (action === "press" && !slot.wasPressed) {
      slot.wasPressed = true;
      handlers.event(index, performance.now());
    } else if (action === "release") {
      slot.wasPressed = false;
    }
  }

  async function writeUtf8Characteristic(characteristic, payload) {
    if (!characteristic) {
      throw new Error("Characteristic not available.");
    }
    const bytes = textEncoder.encode(String(payload).trim());
    if (typeof characteristic.writeValueWithoutResponse === "function") {
      await characteristic.writeValueWithoutResponse(bytes);
    } else {
      await characteristic.writeValue(bytes);
    }
  }

  function getBluetooth() {
    return root.navigator?.bluetooth;
  }

  function scheduleReconnect(index, slot) {
    clearTimeout(slot.reconnectTimer);
    const delayMs = 3000 + index * 350;
    slot.reconnectTimer = setTimeout(() => {
      if (!slot.manualDisconnect && slot.device) {
        connectDevice(index, slot.device).catch(() => {});
      }
    }, delayMs);
  }

  async function connectDevice(index, existingDevice = null) {
    const bt = getBluetooth();
    if (!bt) throw new Error("Web Bluetooth is not supported.");
    const slot = getSlot(index);
    if (!slot) throw new Error(`Invalid buzzer slot: ${index} (1..${MAX_SLOTS})`);

    slot.manualDisconnect = false;

    let device = existingDevice;
    if (!device) {
      status(index, "Device selection open …", false);
      device = await bt.requestDevice({
        filters: [{ services: [SERVICE_UUID] }],
        optionalServices: [SERVICE_UUID, BATTERY_SERVICE_UUID]
      });
    }

    slot.device = device;

    if (slot.disconnectListener && typeof device.removeEventListener === "function") {
      device.removeEventListener("gattserverdisconnected", slot.disconnectListener);
    }

    slot.disconnectListener = () => {
      slot.server = null;
      slot.characteristic = null;
      slot.ledCharacteristic = null;
      slot.colorCharacteristic = null;
      slot.wasPressed = false;

      if (!slot.manualDisconnect) {
        status(index, "Verbindung verloren. Verbinde neu...", false);
        scheduleReconnect(index, slot);
      } else {
        status(index, "Nicht verbunden", false);
      }
    };
    device.addEventListener("gattserverdisconnected", slot.disconnectListener);

    status(index, "Connecting …", false);
    try {
      slot.server = await device.gatt.connect();
      const service = await slot.server.getPrimaryService(SERVICE_UUID);

      slot.characteristic = await service.getCharacteristic(CHARACTERISTIC_UUID);
      slot.listener = e => onNotification(index, e);
      slot.characteristic.addEventListener("characteristicvaluechanged", slot.listener);
      await slot.characteristic.startNotifications();

      try {
        slot.ledCharacteristic = await service.getCharacteristic(LED_CHAR_UUID);
      } catch {
        slot.ledCharacteristic = null;
      }

      try {
        slot.colorCharacteristic = await service.getCharacteristic(COLOR_CHAR_UUID);
      } catch {
        slot.colorCharacteristic = null;
      }

      try {
        const battService = await slot.server.getPrimaryService(BATTERY_SERVICE_UUID);
        const battChar = await battService.getCharacteristic(BATTERY_CHAR_UUID);
        const battValue = await battChar.readValue();
        updateBattery(index, battValue.getUint8(0));
      } catch {}

      status(index, `Connected: ${device.name || "Buzzer"}`, true);
      return device.name || "Buzzer";
    } catch (error) {
      if (!slot.manualDisconnect) {
        scheduleReconnect(index, slot);
      }
      throw error;
    }
  }

  async function disconnect(index) {
    const slot = getSlot(index);
    if (!slot) return;
    slot.manualDisconnect = true;
    clearTimeout(slot.reconnectTimer);
    try {
      if (slot.characteristic && slot.listener && typeof slot.characteristic.removeEventListener === "function") {
        slot.characteristic.removeEventListener("characteristicvaluechanged", slot.listener);
      }
      if (slot.device && slot.device.gatt?.connected) {
        slot.device.gatt.disconnect();
      }
    } finally {
      slots[index - 1] = createEmptySlot(true);
      status(index, "Not connected", false);
      updateBattery(index, null);
    }
  }

  async function setLed(index, command) {
    const slot = getSlot(index);
    if (!slot?.device?.gatt?.connected || !slot.ledCharacteristic) {
      throw new Error(`Slot ${index}: Buzzer ist nicht verbunden oder LED-Characteristic fehlt.`);
    }
    const normalized = String(command || "").trim().toUpperCase();
    if (!normalized) {
      throw new Error("Leeres LED-Kommando.");
    }
    await writeUtf8Characteristic(slot.ledCharacteristic, normalized);
    return normalized;
  }

  async function broadcastLed(command) {
    const results = [];
    for (let i = 1; i <= MAX_SLOTS; i++) {
      if (getSlot(i)?.device?.gatt?.connected && getSlot(i)?.ledCharacteristic) {
        results.push(setLed(i, command));
      }
    }
    return Promise.allSettled(results);
  }

  async function getColor(index) {
    const slot = getSlot(index);
    if (!slot?.device?.gatt?.connected || !slot.colorCharacteristic) {
      throw new Error(`Slot ${index}: Buzzer ist nicht verbunden oder Color-Characteristic fehlt.`);
    }
    const val = await slot.colorCharacteristic.readValue();
    return textDecoder.decode(val).trim();
  }

  async function setColor(index, color) {
    const slot = getSlot(index);
    if (!slot?.device?.gatt?.connected || !slot.colorCharacteristic) {
      throw new Error(`Slot ${index}: Buzzer ist nicht verbunden oder Color-Characteristic fehlt.`);
    }
    const normalized = String(color || "").trim().toUpperCase();
    if (!normalized) {
      throw new Error("Leerer Farbwert.");
    }
    await writeUtf8Characteristic(slot.colorCharacteristic, normalized);
    return normalized;
  }

  const api = {
    maxSlots: MAX_SLOTS,
    isSupported: () => !!getBluetooth(),
    connect: index => connectDevice(index, null),
    disconnect,
    setHandlers(eventHandler, statusHandler, batteryHandler) {
      handlers.event = eventHandler || (() => {});
      handlers.status = statusHandler || (() => {});
      handlers.battery = batteryHandler || (() => {});
    },
    isConnected(index) {
      return !!getSlot(index)?.device?.gatt?.connected;
    },
    getDeviceName(index) {
      return getSlot(index)?.device?.name || null;
    },
    setLed,
    ledOn: index => setLed(index, "ON"),
    ledOff: index => setLed(index, "OFF"),
    blinkLed: (index, count = 3, onMs = 250, offMs = 250) =>
      setLed(index, `BLINK:${count}:${onMs}:${offMs}`),
    pulseLed: (index, durationMs = 500) =>
      setLed(index, `PULSE:${durationMs}`),
    broadcastLed,
    getColor,
    setColor,
    _internal: { parseButtonEvent, onNotification, slots }
  };

  root.TimerBluetooth = api;
  return api;
});