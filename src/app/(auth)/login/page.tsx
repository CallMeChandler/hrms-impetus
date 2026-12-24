import Image from "next/image";
import { redirect } from "next/navigation";
import { getContext } from "@/server/auth/session";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in" };

export default async function LoginPage() {
  if (await getContext()) redirect("/");
  return (
    <main className="relative flex min-h-dvh flex-col bg-white lg:flex-row">
      <section className="flex flex-1 flex-col px-6 py-8 sm:px-10">
        <Image src="/brand/logo.png" alt="Impetus Research" width={160} height={58} priority className="h-auto w-[132px]" />
        <div className="flex flex-1 items-center justify-center py-12">
          <div className="w-full max-w-[380px]">
            <LoginForm />
          </div>
        </div>
        <p className="text-[12px] text-ink-500">For Impetus Research employees. Your access is set up by HR.</p>
      </section>
      <aside className="relative hidden w-[44%] max-w-[640px] overflow-hidden bg-navy-900 lg:flex lg:flex-col lg:justify-end">
        <div className="absolute right-0 top-0 h-2 w-28 bg-red-500" aria-hidden />
        <div className="relative p-12 text-white">
          <p className="text-[28px] font-semibold leading-tight">Your HR work, in one place.</p>
          <p className="mt-3 max-w-md text-[14.5px] leading-relaxed text-navy-100">
            Leave, attendance, salary slips, expense claims and HR requests for the Delhi and Bengaluru offices.
          </p>
        </div>
      </aside>
    </main>
  );
}
