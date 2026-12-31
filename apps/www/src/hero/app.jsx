import './app.css'

export default function App({
  headline = 'Put a real dev environment inside your product.',
  onEdit,
  onToggleTheme,
}) {
  return (
    <main className="hero">
      <header>
        <strong>Playground</strong>
        <nav>
          <a href="https://github.com/Oluwasetemi/playground" target="_blank" rel="noreferrer">
            GitHub
          </a>
          <button type="button" onClick={onToggleTheme}>
            Switch theme
          </button>
        </nav>
      </header>

      <h1>{headline}</h1>

      <footer>
        <p>
          Editor, files, terminal and live preview, as React or Vue
          components. It all runs in the browser, so your users install
          nothing and you run no servers.
        </p>
        <button type="button" className="edit" onClick={onEdit}>
          Edit this page
        </button>
      </footer>
    </main>
  )
}
