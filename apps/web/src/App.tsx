export default function App() {
  return (
    <main className="home-shell">
      <p className="home-eyebrow">LOCAL-FIRST ENGINEERING UTILITIES</p>
      <h1>Agent DevTools</h1>
      <p className="home-intro">Inspect and improve AI-agent workflows with tools that keep your data on your machine.</p>
      <section className="tool-grid" aria-label="Available tools">
        <a className="tool-card" href="/mcp-debugger/">
          <span className="tool-icon">01</span>
          <span className="tool-title">MCP Payload Debugger</span>
          <span className="tool-description">Inspect payload size, token usage, and schema details.</span>
          <span className="tool-link">Open debugger <span aria-hidden="true">→</span></span>
        </a>
        <a className="tool-card" href="/schema-diff/">
          <span className="tool-icon schema-icon">02</span>
          <span className="tool-title">Schema Diff &amp; Redactor</span>
          <span className="tool-description">Compare MCP tool schemas, find breaking changes, and redact sensitive data.</span>
          <span className="tool-link">Open schema diff <span aria-hidden="true">→</span></span>
        </a>
      </section>
    </main>
  );
}
