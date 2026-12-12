// Pantalla provisional del esqueleto: la bienvenida real llega con S1-06 y S1-08.
export function App() {
  return (
    <main className="skeleton">
      <h1>Forja</h1>
      <p>Protocol {window.forja.protocolVersion}</p>
    </main>
  );
}
