import React from 'react';
import { describe, it, expect } from 'vitest';
import { EthicalExchangePDF } from './EthicalExchangePDF';
import type { UnmatchedItem } from '../hooks/useMatchRun';

// EE-03, EE-05..09 core logic: the PDF computes
//   Suggested Price = cost x (1 - discount/100)
// and the suggested-price column header reflects the discount basis
// ("Suggested Price (X% off)").
//
// @react-pdf compresses its output PDF stream (FlateDecode), so the laid-out
// text is not recoverable from renderToString. Instead we render the actual
// component's React element tree (react-pdf primitives ARE React elements) and
// recursively collect every string leaf — this asserts on the real produced
// text (calc + header) without modifying or extracting logic from the impl.

function makeItem(overrides: Partial<UnmatchedItem> = {}): UnmatchedItem {
  return {
    sku: 'SKU100',
    soh: 12,
    description: 'Test Item',
    cost: 50,
    isRanged: true,
    department: 'OTC',
    sourceStore: 'Balwyn',
    ...overrides,
  };
}

// Recursively collect all string/number leaves from a React element tree,
// fully rendering any function components (e.g. EthicalExchangePDF) encountered.
function collectText(node: React.ReactNode, acc: string[]): void {
  if (node == null || node === false || node === true) return;
  if (typeof node === 'string' || typeof node === 'number') {
    acc.push(String(node));
    return;
  }
  if (Array.isArray(node)) {
    node.forEach(n => collectText(n, acc));
    return;
  }
  if (React.isValidElement(node)) {
    const el = node as React.ReactElement<{ children?: React.ReactNode }>;
    // If this is a function component, render it to get its element tree.
    if (typeof el.type === 'function') {
      const rendered = (el.type as (p: unknown) => React.ReactNode)(el.props);
      collectText(rendered, acc);
      return;
    }
    collectText(el.props?.children, acc);
  }
}

function renderedText(items: UnmatchedItem[], discount: number): string {
  const acc: string[] = [];
  collectText(
    <EthicalExchangePDF items={items} orgName="Acme Pharmacy" discount={discount} />,
    acc,
  );
  return acc.join('');
}

describe('EthicalExchangePDF — suggested price calc + discount header', () => {
  it('computes Suggested Price = cost x (1 - 20/100) and labels the header "20% off"', () => {
    // cost 50 @ 20% off => 50 * 0.80 = 40.00
    const text = renderedText([makeItem({ cost: 50 })], 20);

    expect(text).toContain('Suggested Price (20% off)');
    expect(text).toContain('$40.00'); // suggested price
    expect(text).toContain('$50.00'); // price ex GST (unchanged cost)
  });

  it('recomputes Suggested Price at 10% off and updates the header basis', () => {
    // cost 80 @ 10% off => 80 * 0.90 = 72.00
    const text = renderedText([makeItem({ sku: 'SKU200', cost: 80 })], 10);

    expect(text).toContain('Suggested Price (10% off)');
    expect(text).toContain('$72.00'); // suggested price
    expect(text).not.toContain('Suggested Price (20% off)');
  });

  it('rounds the suggested price to 2 decimals on a non-round result', () => {
    // cost 19.99 @ 15% off => 19.99 * 0.85 = 16.9915 -> "$16.99"
    const text = renderedText([makeItem({ sku: 'SKU300', cost: 19.99 })], 15);

    expect(text).toContain('Suggested Price (15% off)');
    expect(text).toContain('$16.99');
  });
});
