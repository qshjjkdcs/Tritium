// M21 — independent Live and Background High-Adaptivity modes with a combined
// CPU budget and an evidence gate for going live.

export class HighAdaptivityController {
  constructor({ validated = false, liveBudget = 30, backgroundBudget = 20, totalBudget = 60 } = {}) {
    this.validated = validated;       // evidence gate: live needs a validated gate
    this.liveBudget = liveBudget;
    this.backgroundBudget = backgroundBudget;
    this.totalBudget = totalBudget;
    this.live = false;
    this.background = false;
  }
  enableLive() {
    if (!this.validated) throw new Error('evidence gate not validated');
    this.checkBudget(this.liveBudget + (this.background ? this.backgroundBudget : 0));
    this.live = true;
  }
  disableLive() { this.live = false; }
  enableBackground() {
    this.checkBudget(this.backgroundBudget + (this.live ? this.liveBudget : 0));
    this.background = true;
  }
  disableBackground() { this.background = false; }
  checkBudget(used) {
    if (used > this.totalBudget) throw new Error('combined CPU budget exceeded');
  }
  usage() { return (this.live ? this.liveBudget : 0) + (this.background ? this.backgroundBudget : 0); }
  state() { return { live: this.live, background: this.background, usage: this.usage(), validated: this.validated }; }
}
