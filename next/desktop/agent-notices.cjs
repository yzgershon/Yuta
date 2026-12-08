'use strict';

// Background events wait briefly for a free notch. A Windows/app suppression
// clears the presentation; the original session or question stays in Sessions.
class AgentNotices {
  constructor(onChange, now = Date.now) {
    this.onChange = onChange;
    this.now = now;
    this.pending = new Set();
    this.queue = [];
    this.active = null;
    this.finished = new Map();
  }
  enqueue(notice) {
    this.queue = [...this.queue, {...notice, queuedAt:this.now()}].slice(-24);
  }
  requests(requests) {
    const ids = new Set();
    for (const request of requests) {
      if (request.expires <= this.now()) continue;
      ids.add(request.id);
      if (!this.pending.has(request.id)) this.enqueue({kind:'request', id:request.id});
    }
    this.pending = ids;
    this.queue = this.queue.filter(item => item.kind !== 'request' || ids.has(item.id));
    if (this.active?.kind === 'request' && !ids.has(this.active.id)) this.dismiss(this.active.id);
  }
  complete(session) {
    // The same turn can arrive through both a local hook and the GatedSpace poll.
    const key = JSON.stringify([session.provider,session.sessionId,session.summary || session.step]);
    const now = this.now();
    for (const [id,entry] of this.finished) if (now-entry.at > 15000) this.finished.delete(id);
    const prior = this.finished.get(key);
    if (prior && (!session.completionKey || !prior.turn || prior.turn === session.completionKey)) {
      if (session.completionKey) prior.turn = session.completionKey;
      return;
    }
    this.finished.set(key,{at:now,turn:session.completionKey});
    this.enqueue({kind:'complete', id:session.id, session:{...session}});
  }
  dismiss(id) {
    if (!this.active || (id !== undefined && this.active.id !== id)) return;
    this.active = null;
    this.onChange(null);
  }
  tick(availability) {
    const now = this.now();
    if (availability === 'suppress') {this.queue=[]; this.dismiss(); return;}
    this.queue = this.queue.filter(item => now - item.queuedAt < 60000);
    if (availability === 'wait') {
      if (this.active && this.active.expires > now && now-this.active.queuedAt < 60000) {
        this.queue.unshift({...this.active, remaining:this.active.expires-now});
      }
      this.dismiss(); return;
    }
    if (this.active && this.active.expires > now) return;
    const next = this.queue.shift();
    if (!next) {this.dismiss(); return;}
    this.active = {...next, expires:now+(next.remaining ?? (next.kind === 'request' ? 9000 : 6500))};
    this.onChange(this.active);
  }
}

module.exports = {AgentNotices};
