import { SignIn as ClerkSignIn } from '@clerk/react';

export default function SignIn() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--surface-2)]">
      <div className="max-w-[400px] w-full p-8 rounded-lg border border-[var(--hairline-strong)] bg-[var(--surface-1)]">
        <h1
          className="font-bold text-[28px] text-[var(--ink)] mb-1"
        >
          Sign in to PharmIQ
        </h1>
        <p
          className="text-base text-[var(--ink-muted)] mb-6"
        >
          Smart Ops. Better Margins.
        </p>
        <ClerkSignIn
          routing="path"
          path="/sign-in"
          fallbackRedirectUrl="/"
          appearance={{
            variables: {
              colorPrimary: '#0F766E',
              colorForeground: '#0F172A',
              colorBackground: '#FFFFFF',
              
            },
          }}
        />
      </div>
    </div>
  );
}
