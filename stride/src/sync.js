/* One serialized cloud queue. Local generation protects edits made in flight. */
(function (root) {
  class JournalSync {
    constructor({
      request,
      read,
      write,
      change = () => {},
      schedule = (fn, ms) => setTimeout(fn, ms),
    }) {
      Object.assign(this, { request, read, write, change, schedule });
      this.status = "local";
      this.busy = false;
      this.ready = false;
      this.attempt = 0;
      this.stopped = false;
      this.conflict = null;
    }
    notify(status) {
      this.status = status;
      this.change(status);
    }
    changed() {
      if (this.stopped) return;
      this.notify(this.conflict ? "conflict" : "pending");
      this.schedule(() => this.flush(), 700);
    }
    async refresh() {
      if (this.busy || this.stopped || this.conflict) return;
      this.busy = true;
      this.notify("loading");
      try {
        const remote = await this.request("GET");
        if (this.stopped) return;
        const local = this.read();
        if (local.dirty) {
          if (local.revision !== remote.revision) {
            this.conflict = remote;
            this.notify("conflict");
          } else {
            this.ready = true;
            this.notify("pending");
          }
        } else {
          this.write({
            state: remote.state || local.state,
            revision: remote.revision,
            dirty: !remote.state,
            generation: local.generation,
          });
          this.ready = true;
          this.notify(remote.state ? "synced" : "pending");
        }
      } catch (e) {
        this.error(e);
      } finally {
        this.busy = false;
        if (this.ready && this.read().dirty && !this.conflict)
          this.schedule(() => this.flush(), 0);
      }
    }
    async flush() {
      if (this.busy || this.stopped || this.conflict) return;
      if (!this.ready) return this.refresh();
      const current = this.read();
      if (!current.dirty) return;
      const generation = current.generation,
        revision = current.revision;
      const snapshot = JSON.parse(JSON.stringify(current.state));
      this.busy = true;
      this.notify("saving");
      let success = false;
      try {
        const result = await this.request("PUT", { state: snapshot, revision });
        if (this.stopped) return;
        const latest = this.read();
        this.write({
          ...latest,
          revision: result.revision,
          dirty: latest.generation !== generation,
        });
        this.attempt = 0;
        success = true;
        this.notify(this.read().dirty ? "pending" : "synced");
      } catch (e) {
        if (e.status === 409) {
          this.ready = false;
          this.conflict = { revision: null, state: null };
          this.notify("conflict");
        } else this.error(e);
      } finally {
        this.busy = false;
        if (success && this.read().dirty) this.schedule(() => this.flush(), 0);
      }
    }
    error(e) {
      if (e.status === 401 || e.status === 403) {
        this.stopped = true;
        this.notify("auth");
        return;
      }
      if (e.status === 413 || e.status === 400 || e.status === 422) {
        this.notify("invalid");
        return;
      }
      this.notify("offline");
      const delay = Math.min(60000, 2000 * 2 ** Math.min(this.attempt++, 5));
      this.schedule(() => {
        if (!this.stopped && !this.conflict)
          this.ready ? this.flush() : this.refresh();
      }, delay);
    }
    async inspectConflict() {
      if (this.busy || this.stopped) return;
      this.busy = true;
      try {
        const remote = await this.request("GET");
        if (this.stopped) return;
        this.conflict = remote;
        this.notify("conflict");
        return this.conflict;
      } catch (e) {
        this.error(e);
      } finally {
        this.busy = false;
      }
    }
    async resolve(mode) {
      if (this.busy || this.stopped) return;
      const remote = await this.inspectConflict();
      if (!remote) return;
      const latest = this.read();
      if (mode === "cloud")
        this.write({
          state: remote.state || root.StrideCore.defaults(),
          revision: remote.revision,
          dirty: false,
          generation: latest.generation + 1,
        });
      else if (mode === "local")
        this.write({
          ...latest,
          revision: remote.revision,
          dirty: true,
          generation: latest.generation + 1,
        });
      else throw Error("Unknown resolution");
      this.conflict = null;
      this.ready = true;
      this.notify(mode === "cloud" ? "synced" : "pending");
      if (mode === "local") await this.flush();
    }
  }
  root.StrideSync = JournalSync;
})(globalThis);
