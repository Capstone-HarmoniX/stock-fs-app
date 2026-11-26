import { Suspense } from "react";
import { PageSkeleton } from "@/components/app/ui";
import { ProductScreen } from "@/components/screens/product-screen";

async function Screen({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ProductScreen id={id} />;
}

export default function Page({ params }: PageProps<"/stok/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Screen params={params} />
    </Suspense>
  );
}
