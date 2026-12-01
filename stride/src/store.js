/* Each tab keeps its own pending replica. Only acknowledged state is shared. */
(function (root) {
  class AccountStore {
    constructor(storage, tabId) {
      this.storage = storage;
      this.tabId = tabId;
    }
    key(user) {
      return "stride-v3:" + user;
    }
    replica(user) {
      return this.key(user) + ":replica:" + this.tabId;
    }
    read(user) {
      const local = this.storage.getItem(this.replica(user));
      return JSON.parse(
        local || this.storage.getItem(this.key(user)) || "null",
      );
    }
    write(user, envelope) {
      const text = JSON.stringify(envelope);
      this.storage.setItem(this.replica(user), text);
      if (!envelope.dirty) this.storage.setItem(this.key(user), text);
    }
    copies(user) {
      const prefix = this.key(user) + ":replica:";
      const list = [];
      for (let i = 0; i < this.storage.length; i++) {
        const key = this.storage.key(i);
        if (key?.startsWith(prefix) && key !== this.replica(user)) {
          try {
            const value = JSON.parse(this.storage.getItem(key));
            if (value?.dirty) list.push({ key, value });
          } catch {}
        }
      }
      return list;
    }
    clear(user) {
      const prefix = this.key(user);
      const keys = [];
      for (let i = 0; i < this.storage.length; i++) {
        const key = this.storage.key(i);
        if (key === prefix || key?.startsWith(prefix + ":replica:"))
          keys.push(key);
      }
      for (const key of keys) this.storage.removeItem(key);
    }
  }
  root.StrideStore = AccountStore;
})(globalThis);
