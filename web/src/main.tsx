import React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createBrowserRouter, Link, RouterProvider, useRouteError } from "react-router-dom";
import { Layout } from "./components/Layout";
import { WalletProvider } from "./components/Wallet";
import { AgreementPage } from "./pages/AgreementPage";
import { Create } from "./pages/Create";
import { Home } from "./pages/Home";
import { Mine } from "./pages/Mine";
import { Verify } from "./pages/Verify";
import "./styles.css";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 2, refetchOnWindowFocus: true, staleTime: 5_000 },
  },
});

function NotFound() {
  return (
    <div className="wrap page stack" style={{ maxWidth: 560 }}>
      <h1 className="title">Page not found</h1>
      <p className="muted">
        <Link to="/">Back to Pactum</Link>
      </p>
    </div>
  );
}

/** Never a blank page: if rendering fails, say so and offer a way back. */
function Crash() {
  const error = useRouteError();
  return (
    <div className="wrap page stack" style={{ maxWidth: 640 }}>
      <h1 className="title">Something broke on this page</h1>
      <p className="muted">
        Nothing on chain is affected, and no document left your device. Reload the page, or go back to the start.
      </p>
      <p className="hash">{error instanceof Error ? error.message : String(error)}</p>
      <p className="row">
        <button className="btn" onClick={() => window.location.reload()}>
          Reload
        </button>
        <a href="/">Back to Pactum</a>
      </p>
    </div>
  );
}

const router = createBrowserRouter([
  {
    element: <Layout />,
    errorElement: <Crash />,
    children: [
      { path: "/", element: <Home /> },
      { path: "/new", element: <Create /> },
      { path: "/verify", element: <Verify /> },
      { path: "/me", element: <Mine /> },
      { path: "/a/:id", element: <AgreementPage /> },
      { path: "*", element: <NotFound /> },
    ],
  },
]);

const container = document.getElementById("root");
if (!container) throw new Error("Root element #root not found");

createRoot(container).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <WalletProvider>
        <RouterProvider router={router} />
      </WalletProvider>
    </QueryClientProvider>
  </React.StrictMode>,
);
