import { redirect } from "next/navigation";
import { auth, signIn } from "@/auth";
import { PlainHeader } from "@/components/brand";
import { GitHubIcon, GoogleIcon } from "@/components/provider-icons";
import { StartScreen } from "@/components/start-screen";
import { safeRedirectPath } from "@/lib/redirect";

const MESSAGES: Record<string, string> = {
  OAuthAccountNotLinked:
    "This email is already linked to your other sign-in method. Use that one instead.",
  AccessDenied: "Sign-in was cancelled or denied.",
};

export default async function SignIn({ searchParams }: PageProps<"/signin">) {
  const params = await searchParams;
  const error = typeof params.error === "string" ? params.error : undefined;
  const redirectTo = safeRedirectPath(
    typeof params.callbackUrl === "string" ? params.callbackUrl : undefined,
  );

  // A signed-in user only lands here when connecting another sign-in method failed.
  if ((await auth())?.user) {
    redirect(error ? `/settings?link_error=${encodeURIComponent(error)}` : redirectTo);
  }

  return (
    <>
      <PlainHeader />
      <main>
        <StartScreen>
          {error && (
            <p role="alert" className="mb-4 font-semibold text-high">
              {MESSAGES[error] ?? "Sign-in failed. Try again."}
            </p>
          )}
          <p className="mb-3 font-semibold">Sign in to check a link</p>
          <div className="flex flex-wrap gap-3">
            <form
              className="max-sm:w-full"
              action={async () => {
                "use server";
                await signIn("github", { redirectTo });
              }}
            >
              <button className="btn btn-solid min-h-[58px] max-sm:w-full">
                <GitHubIcon />
                Continue with GitHub
              </button>
            </form>
            <form
              className="max-sm:w-full"
              action={async () => {
                "use server";
                await signIn("google", { redirectTo });
              }}
            >
              <button className="btn min-h-[58px] bg-bg max-sm:w-full">
                <GoogleIcon />
                Continue with Google
              </button>
            </form>
          </div>
          <p className="mt-3.5 text-sm text-muted">
            Your first sign-in creates an account and a personal org.
          </p>
        </StartScreen>
      </main>
    </>
  );
}
