import { Suspense } from "react";
import { LoginScreen } from "@/components/screens/login-screen";

export default function Page() {
  // LoginScreen reads ?next= via useSearchParams; Cache Components requires it
  // to sit inside <Suspense> or the build fails (docs/INTEGRATION.md §4.4).
  return (
    <Suspense>
      <LoginScreen />
    </Suspense>
  );
}
