// Serialized fire-and-forget saves, keyed: PUT tanpa urutan bisa
// mendarat terbalik di server (request lama yang lambat menimpa
// yang baru), jadi save berikutnya untuk kunci yang sama
// menunggu yang sebelumnya selesai. Kunci beda tetap paralel;
// kegagalan satu save tidak memutus rantai.
export function createSerializedMirror(
  save: (key: string, payload: unknown) => Promise<void>,
): (key: string, payload: unknown) => void {
  const chains = new Map<string, Promise<void>>();
  return (key, payload) => {
    const next = (chains.get(key) ?? Promise.resolve())
      .catch(() => undefined)
      .then(() => save(key, payload))
      .catch(() => undefined);
    chains.set(key, next);
    void next.then(() => {
      if (chains.get(key) === next) chains.delete(key);
    });
  };
}
