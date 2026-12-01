(function (root) {
  const enc = new TextEncoder(),
    dec = new TextDecoder();
  const base = (b) => btoa(String.fromCharCode(...new Uint8Array(b))),
    unbase = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  let key = null,
    owner = null,
    queue = Promise.resolve();
  async function derive(pass, salt) {
    const raw = await crypto.subtle.importKey(
      "raw",
      enc.encode(pass),
      "PBKDF2",
      false,
      ["deriveKey"],
    );
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", salt, iterations: 210000, hash: "SHA-256" },
      raw,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
  }
  root.StrideVault = {
    async enable(user, envelope, pass) {
      if (pass.length < 10) throw Error("Нужно не менее 10 символов.");
      const salt = crypto.getRandomValues(new Uint8Array(16));
      key = await derive(pass, salt);
      owner = user;
      localStorage.setItem(
        "stride-offline",
        JSON.stringify({ owner, salt: base(salt) }),
      );
      await this.save(user, envelope);
    },
    save(user, envelope) {
      if (!key || owner !== user) return Promise.resolve();
      const payload = JSON.stringify(envelope),
        activeKey = key;
      queue = queue
        .catch(() => {})
        .then(async () => {
          const current = JSON.parse(
            localStorage.getItem("stride-offline") || "null",
          );
          if (!current || current.owner !== user) return;
          const iv = crypto.getRandomValues(new Uint8Array(12));
          const ciphertext = await crypto.subtle.encrypt(
            { name: "AES-GCM", iv, additionalData: enc.encode(user) },
            activeKey,
            enc.encode(payload),
          );
          localStorage.setItem(
            "stride-offline",
            JSON.stringify({
              ...current,
              iv: base(iv),
              ciphertext: base(ciphertext),
            }),
          );
        });
      return queue;
    },
    async unlock(pass) {
      const record = JSON.parse(
        localStorage.getItem("stride-offline") || "null",
      );
      if (!record?.ciphertext) throw Error("Нет подготовленной офлайн-копии.");
      const k = await derive(pass, unbase(record.salt));
      let data;
      try {
        data = await crypto.subtle.decrypt(
          {
            name: "AES-GCM",
            iv: unbase(record.iv),
            additionalData: enc.encode(record.owner),
          },
          k,
          unbase(record.ciphertext),
        );
      } catch {
        throw Error("Неверная парольная фраза или повреждённая копия.");
      }
      key = k;
      owner = record.owner;
      return { owner, envelope: JSON.parse(dec.decode(data)) };
    },
    clear() {
      key = null;
      owner = null;
      localStorage.removeItem("stride-offline");
    },
  };
})(globalThis);
