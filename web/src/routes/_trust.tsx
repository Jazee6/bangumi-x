import { createFileRoute, Outlet } from "@tanstack/react-router";

import { TrustLayout } from "@/components/trust-layout";
import { CACHE_CONTROL } from "@/lib/seo";

export const Route = createFileRoute("/_trust")({
  headers: () => ({
    "Cache-Control": CACHE_CONTROL.directory,
  }),
  component: TrustPageLayout,
});

function TrustPageLayout() {
  return (
    <TrustLayout>
      <Outlet />
    </TrustLayout>
  );
}
