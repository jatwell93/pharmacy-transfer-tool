import { CreateOrganization } from '@clerk/react';

export default function OrgSetup() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--surface-2)]">
      <div className="max-w-[400px] w-full p-8 rounded-lg border border-[var(--hairline-strong)] bg-[var(--surface-1)]">
        <h1
          className="font-bold text-[28px] text-[var(--ink)] mb-3"
        >
          Set up your pharmacy group
        </h1>
        <p
          className="text-base text-[var(--ink-muted)] mb-6"
        >
          You need a pharmacy group to use PharmIQ.
        </p>
        <CreateOrganization />
      </div>
    </div>
  );
}
