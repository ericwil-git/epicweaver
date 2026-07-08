import { createBrowserRouter } from "react-router-dom";
import { LandingRoute } from "./routes/Landing.js";
import { AdminRoute } from "./routes/Admin.js";
import { JoinRoute } from "./routes/Join.js";
import { PlayerRoute } from "./routes/Player.js";
import { TableRoute } from "./routes/Table.js";

/**
 * MVP routes (§10.3). Required for the vertical slice:
 * /admin, /join, /player/:sessionId, /table/:sessionId.
 */
export const router = createBrowserRouter([
  { path: "/", element: <LandingRoute /> },
  { path: "/admin", element: <AdminRoute /> },
  { path: "/join", element: <JoinRoute /> },
  { path: "/player/:sessionId", element: <PlayerRoute /> },
  { path: "/table/:sessionId", element: <TableRoute /> },
]);
