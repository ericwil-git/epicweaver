import { Link } from "react-router-dom";

export function LandingRoute() {
  return (
    <main className="screen">
      <h1>EpicWeaver</h1>
      <p className="tagline">An AI Game Master for the family table.</p>
      <nav className="links">
        <Link to="/admin">Admin Studio</Link>
        <Link to="/join">Join a Session</Link>
      </nav>
      <p className="hint">MVP adventure: Ashes of the Old Watch</p>
    </main>
  );
}
