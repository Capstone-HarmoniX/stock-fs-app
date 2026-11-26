import { Suspense } from "react";
import { PageSkeleton } from "@/components/app/ui";
import { OrderScreen } from "@/components/screens/order-screen";

async function Screen({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <OrderScreen id={id} />;
}

export default function Page({ params }: PageProps<"/pesanan/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Screen params={params} />
    </Suspense>
  );
}
