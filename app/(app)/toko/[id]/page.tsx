import { Suspense } from "react";
import { PageSkeleton } from "@/components/app/ui";
import { StoreScreen } from "@/components/screens/store-screen";

async function Screen({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <StoreScreen id={id} />;
}

export default function Page({ params }: PageProps<"/toko/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Screen params={params} />
    </Suspense>
  );
}
