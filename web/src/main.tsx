import React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createBrowserRouter, Link, RouterProvider } from "react-router-dom";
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
    <div className="wrap stack" style={{ maxWidth: 560 }}>
      <h1 className="title">Page not found</h1>
      <p className="muted">
        <Link to="/">Back to Pactum</Link>
      </p>
    </div>
  );
}

const router = createBrowserRouter([
  {
    element: <Layout />,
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
