import { Suspense } from "react";
import LoginForm from "./LoginForm";
import LoginLoading from "./LoginLoading";

export default function LoginPage() {
  return (
    <Suspense
      fallback={<LoginLoading />}
    >
      <LoginForm />
    </Suspense>
  );
}
