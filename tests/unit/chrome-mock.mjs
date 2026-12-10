export function makeStorageArea(initial = {}) {
  const data = new Map(Object.entries(structuredClone(initial)));
  const listeners = new Set();
  let setCalls = 0;

  const emit = (changes, areaName) => {
    for (const fn of listeners) fn(changes, areaName);
  };

  return {
    area: {
      async get(keys) {
        if (keys == null) return Object.fromEntries(data.entries());
        const list = Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : Object.keys(keys);
        const out = {};
        for (const k of list) {
          if (data.has(k)) out[k] = structuredClone(data.get(k));
          else if (keys && typeof keys === 'object' && !Array.isArray(keys) && k in keys) out[k] = keys[k];
        }
        return out;
      },
      async set(obj) {
        setCalls++;
        const changes = {};
        for (const [k, v] of Object.entries(obj)) {
          changes[k] = { oldValue: data.has(k) ? structuredClone(data.get(k)) : undefined, newValue: structuredClone(v) };
          data.set(k, structuredClone(v));
        }
        emit(changes, 'sync');
      },
      async remove(keys) {
        const list = Array.isArray(keys) ? keys : [keys];
        const changes = {};
        for (const k of list) {
          if (data.has(k)) {
            changes[k] = { oldValue: structuredClone(data.get(k)), newValue: undefined };
            data.delete(k);
          }
        }
        if (Object.keys(changes).length) emit(changes, 'sync');
      },
      async clear() {
        data.clear();
      },
      onChanged: {
        addListener: (fn) => listeners.add(fn),
        removeListener: (fn) => listeners.delete(fn),
      },
    },
    dump: () => Object.fromEntries(data.entries()),
    getSetCalls: () => setCalls,
    resetSetCalls: () => { setCalls = 0; },
    emit,
  };
}

export function installChromeMock() {
  const local = makeStorageArea();
  const sync = makeStorageArea();
  const changeListeners = new Set();

  const wireArea = (wrap, name) => {
    wrap.area.onChanged.addListener((changes) => {
      for (const fn of changeListeners) fn(changes, name);
    });
  };
  wireArea(local, 'local');
  wireArea(sync, 'sync');

  globalThis.chrome = {
    runtime: {
      id: 'test-ext-id',
      getManifest: () => ({ version: '1.2.0' }),
    },
    storage: {
      local: local.area,
      sync: sync.area,
      onChanged: {
        addListener: (fn) => changeListeners.add(fn),
        removeListener: (fn) => changeListeners.delete(fn),
      },
    },
  };

  return { local, sync };
}
