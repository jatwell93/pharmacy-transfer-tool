import React from 'react';
import { Store } from '../hooks/useStores';
import FileStatusBadge from './FileStatusBadge';

interface StoreCardProps {
  store: Store;
  onUploadClick: (store: Store) => void;
}

export default function StoreCard({ store, onUploadClick }: StoreCardProps) {
  // Incomplete indicator: visible ONLY when exactly one of rouUploadedAt/dsUploadedAt is non-null
  const isIncomplete =
    (store.rouUploadedAt !== null) !== (store.dsUploadedAt !== null);

  const displayName = store.storeNumber
    ? `${store.name} (${store.storeNumber})`
    : store.name;

  return (
    <div className="bg-[var(--surface-1)] border border-[var(--hairline-strong)] rounded-lg p-4 flex flex-col gap-3">
      <div>
        <h2
          className="text-base font-semibold text-[var(--ink)]"
        >
          {displayName}
        </h2>
      </div>

      {isIncomplete && (
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-[var(--color-amber)] flex-shrink-0" aria-hidden="true" />
          <span className="text-sm text-[var(--color-warning-text)]">Missing files</span>
        </div>
      )}

      <div className="flex flex-col gap-1">
        <FileStatusBadge label="ROU" uploadedAt={store.rouUploadedAt} />
        <FileStatusBadge label="Dead" uploadedAt={store.dsUploadedAt} />
      </div>

      <button
        type="button"
        onClick={() => onUploadClick(store)}
        className="mt-auto text-sm text-[var(--color-teal-text)] font-semibold min-h-[44px] px-3 hover:underline cursor-pointer text-left focus-visible:outline-2 focus-visible:outline-[var(--color-teal)] focus-visible:outline-offset-2"
      >
        Upload files
      </button>
    </div>
  );
}
