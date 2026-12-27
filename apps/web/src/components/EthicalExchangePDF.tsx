// apps/web/src/components/EthicalExchangePDF.tsx
// PharmIQ Ethical Exchange Listing — @react-pdf/renderer document component.
// Landscape A4, grouped by source store. Pre-fills FRED-known fields + a suggested
// listing price (configurable % off cost); blanks signal pharmacist fill-in.
// Fonts and colours come from ./pdfTheme (bundled, no runtime CDN).

import { Document, Page, View, Text, StyleSheet } from '@react-pdf/renderer';
import { PDF_FONT, PDF_COLOURS } from './pdfTheme';
import type { UnmatchedItem } from '../hooks/useMatchRun';

// --- Column definitions (EE-05..EE-09) ---
// Landscape order: pre-filled cols first (SKU → Suggested Price), then blank fill-in cols.
const COLUMNS = [
  { key: 'sku',       header: 'SKU',            flex: 1.2, prefilled: true  },
  { key: 'name',      header: 'Item Name',      flex: 3,   prefilled: true  },
  { key: 'qty',       header: 'Qty',            flex: 0.8, prefilled: true  },
  { key: 'price',     header: 'Price ex GST',   flex: 1.2, prefilled: true  },
  { key: 'suggested', header: 'Suggested Price', flex: 1.4, prefilled: true }, // header gets discount suffix
  { key: 'strength',  header: 'Strength',       flex: 1,   prefilled: false },
  { key: 'units',     header: 'Units/Pkt',      flex: 1,   prefilled: false },
  { key: 'expiry',    header: 'Expiry',         flex: 1,   prefilled: false },
  { key: 'state',     header: 'State',          flex: 0.9, prefilled: false },
  { key: 'cold',      header: 'Cold Chain',     flex: 1,   prefilled: false },
] as const;

// --- Styles ---
// Mirror TransferReportPDF style tokens for visual consistency (D-14, D-15).
const styles = StyleSheet.create({
  page: {
    padding: 32,
    fontSize: 9,
    fontFamily: PDF_FONT,
    backgroundColor: PDF_COLOURS.surface1,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 16,
    paddingBottom: 10,
    borderBottom: `1px solid ${PDF_COLOURS.surface4}`,
  },
  titleBlock: {
    flexDirection: 'column',
  },
  title: {
    fontSize: 14,
    fontFamily: PDF_FONT,
    fontWeight: 700,
    color: PDF_COLOURS.teal,
    marginBottom: 3,
  },
  subtitle: {
    fontSize: 8,
    color: PDF_COLOURS.inkMuted,
  },
  tableHeaderRow: {
    flexDirection: 'row',
    backgroundColor: PDF_COLOURS.surface3,
    paddingVertical: 6,
    paddingHorizontal: 4,
    borderBottom: `1.5px solid ${PDF_COLOURS.border}`,
  },
  // Store sub-heading band (EE-05)
  storeHeadingRow: {
    backgroundColor: PDF_COLOURS.teal,
    paddingVertical: 5,
    paddingHorizontal: 6,
    marginTop: 8,
  },
  storeHeadingText: {
    fontSize: 9,
    fontFamily: PDF_FONT,
    fontWeight: 700,
    color: PDF_COLOURS.surface1,
  },
  tableRow: {
    flexDirection: 'row',
    paddingVertical: 5,
    paddingHorizontal: 4,
    borderBottom: `1px solid ${PDF_COLOURS.surface4}`,
  },
  tableRowAlt: {
    flexDirection: 'row',
    paddingVertical: 5,
    paddingHorizontal: 4,
    borderBottom: `1px solid ${PDF_COLOURS.surface4}`,
    backgroundColor: PDF_COLOURS.surface3,
  },
  colHeader: {
    fontSize: 8,
    fontFamily: PDF_FONT,
    fontWeight: 700,
    color: PDF_COLOURS.inkMuted,
  },
  col: {
    fontSize: 8,
    color: PDF_COLOURS.ink,
  },
  colMuted: {
    fontSize: 8,
    color: PDF_COLOURS.inkMeta,  // lighter than standard colMuted — signals "fill here"
  },
  footer: {
    position: 'absolute',
    bottom: 20,
    left: 32,
    right: 32,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  footerText: {
    fontSize: 7,
    color: PDF_COLOURS.inkMeta,
  },
});

// --- Props ---
interface EthicalExchangePDFProps {
  items: UnmatchedItem[];
  orgName: string;
  discount: number; // % off cost for the suggested listing price (EE-07, EE-08)
}

// Group items by source store, sorted alphabetically (EE-05).
function groupByStore(items: UnmatchedItem[]): [string, UnmatchedItem[]][] {
  const map = new Map<string, UnmatchedItem[]>();
  for (const item of items) {
    const list = map.get(item.sourceStore);
    if (list) list.push(item);
    else map.set(item.sourceStore, [item]);
  }
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
}

// Header label for a column — suggested price gets the discount suffix (EE-07).
function headerLabel(col: (typeof COLUMNS)[number], discount: number): string {
  return col.key === 'suggested' ? `Suggested Price (${discount}% off)` : col.header;
}

// Pre-filled cell value for a given column; blank cols render fill-in underscores.
function cellValue(col: (typeof COLUMNS)[number], item: UnmatchedItem, discount: number): string {
  switch (col.key) {
    case 'sku':       return item.sku;
    case 'name':      return item.description;
    case 'qty':       return item.soh.toFixed(0);
    case 'price':     return `$${item.cost.toFixed(2)}`;
    case 'suggested': return `$${(item.cost * (1 - discount / 100)).toFixed(2)}`;
    default:          return '____';
  }
}

// --- Component ---
export function EthicalExchangePDF({ items, orgName, discount }: EthicalExchangePDFProps) {
  const generatedDate = new Date().toISOString().split('T')[0];
  const groups = groupByStore(items);

  return (
    <Document title="PharmIQ — Ethical Exchange Listing" author="PharmIQ">
      <Page size="A4" orientation="landscape" style={styles.page}>

        {/* Header (D-14) */}
        <View style={styles.header}>
          <View style={styles.titleBlock}>
            <Text style={styles.title}>PharmIQ — Ethical Exchange Listing</Text>
            <Text style={styles.subtitle}>{orgName} · Generated {generatedDate}</Text>
          </View>
          <View style={styles.titleBlock}>
            <Text style={styles.subtitle}>{items.length} item{items.length !== 1 ? 's' : ''}</Text>
          </View>
        </View>

        {/* Table header row */}
        <View style={styles.tableHeaderRow} fixed>
          {COLUMNS.map(col => (
            <Text key={col.key} style={[styles.colHeader, { flex: col.flex }]}>
              {headerLabel(col, discount)}
            </Text>
          ))}
        </View>

        {/* Grouped data rows (EE-05, EE-06, EE-07) */}
        {/* No wrap={false} on the group: a store with more rows than fit on one page
            must be allowed to flow across pages, else react-pdf clips the overflow
            (heading visible, rows hidden). Heading band stays unsplit + won't orphan. */}
        {groups.map(([store, storeItems]) => (
          <View key={store}>
            {/* Store sub-heading band — keep intact, and don't strand at page bottom */}
            <View style={styles.storeHeadingRow} wrap={false} minPresenceAhead={40}>
              <Text style={styles.storeHeadingText}>
                {store} — {storeItems.length} item{storeItems.length !== 1 ? 's' : ''}
              </Text>
            </View>
            {/* Item rows */}
            {storeItems.map((item, index) => (
              <View
                key={`${item.sku}-${item.sourceStore}`}
                style={index % 2 === 0 ? styles.tableRow : styles.tableRowAlt}
                wrap={false}
              >
                {COLUMNS.map(col => (
                  <Text
                    key={col.key}
                    style={[col.prefilled ? styles.col : styles.colMuted, { flex: col.flex }]}
                  >
                    {cellValue(col, item, discount)}
                  </Text>
                ))}
              </View>
            ))}
          </View>
        ))}

        {/* Footer (D-15) */}
        <View style={styles.footer} fixed>
          <Text style={styles.footerText}>PharmIQ Stock Transfer · pharmiq.com.au</Text>
          <Text
            style={styles.footerText}
            render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`}
          />
        </View>

      </Page>
    </Document>
  );
}
