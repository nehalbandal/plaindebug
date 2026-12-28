# Product Philosophy: PlainDebug

> **Our Wedge:** While others build sprawling suites, daemons, and hosted gateways, PlainDebug wins by being the **fastest, safest, and lowest-friction utility** for two jobs in AI development: catching breaking changes and sharing debugging data safely.

We don't compete on having the most features. Anyone can generate code quickly now. We compete on **trust, clarity, and how little we ask of the user**.

---

## 1. The Three Pillars

### Radical Simplicity (The 10-Second Rule)
* **Zero setup, instant value:** A developer should get their first useful answer in under 10 seconds—paste JSON in a browser tab or run a single CLI/CI command.
* **No daemons, no accounts, no config sprawl:** If a feature requires a database, a login, a background proxy, or a 40-line config file to do something basic, it doesn't belong here.
* **Plain feedback over clever dashboards:** Clear **Red (Stop)** and **Yellow (Heads-Up)** signals beat noisy scorecards and endless charts.

### Zero-Trust Privacy (Never Hold the Keys)
* **Local-first by default:** Payloads and snapshots stay in the user's browser or local CI runner. We do not send sensitive tool data to external servers.
* **No hot-path traffic:** We never sit in front of production APIs, store OAuth tokens, or ask for security reviews to be useful.
* **Safe to share:** Debugging outputs and redactions should reduce exposure risk, never create new leakage paths.

### Reliability Over Feature Count (Fewer Rules, Zero Noise)
* **High signal beats high coverage:** Five deterministic rules with zero false positives are worth more than fifty noisy checks that teams eventually mute.
* **Deterministic before "smart":** Prefer repeatable JSON Schema and structural rules over unpredictable LLM-as-a-judge checks.
* **Small surface area:** Every feature added is a feature a solo maintainer has to keep working. Cut anything that doesn't directly catch a breaking change or protect shared data.

---

## 2. The Feature Gate (Check Before Building)

Every new feature, rule, or tool must pass **all four** questions before a line of code is written:

1. **Does it map to one of our two problems?** (Catching changes that break an AI system, or sharing debugging data safely—not a side quest. MCP, agents, RAG and testing all count if the problem is one of these.)
2. **Can a stranger use it in 10 seconds?** (No login, no proxy, no heavy onboarding.)
3. **Does it stay zero-trust?** (Runs locally/in-browser with zero production credentials.)
4. **Is the output deterministic?** (Same input always produces the exact same result, with near-zero false positives.)

*If a feature fails even one question, put it in `Backlog / Out of Scope` and move on.*

---

## 3. Overlap Is Fine—Bloat Is Not
Other tools will overlap with pieces of what we do. That's fine. When we choose to solve an overlapping problem, our angle is always the same: **simpler to start, safer to trust, and easier to live with.**
