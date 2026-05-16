// apps/web/src/components/EthicalExchangePDF.tsx
// PharmIQ Ethical Exchange Listing — @react-pdf/renderer document component.
// Portrait A4. Pre-fills FRED-known fields; blanks signal pharmacist fill-in.
// Uses Helvetica — no external font loading (same pattern as TransferReportPDF.tsx).

import { Document, Page, View, Text, StyleSheet } from '@react-pdf/renderer';
import type { UnmatchedItem } from '../hooks/useMatchRun';

// --- Column definitions (D-13) ---
const COLUMNS = [
  { header: 'Item Name',    flex: 3   },
  { header: 'Strength',     flex: 1   },
  { header: 'Units/Pkt',    flex: 1   },
  { header: 'Qty',          flex: 0.8 },
  { header: 'Expiry',       flex: 1   },
  { header: 'Price ex GST', flex: 1   },
  { header: 'State',        flex: 0.8 },
  { header: 'Cold Chain',   flex: 0.8 },
] as const;

// --- Styles ---
// Mirror TransferReportPDF style tokens exactly for visual consistency (D-14, D-15).
const styles = StyleSheet.create({
  page: {
    padding: 32,
    fontSize: 9,
    fontFamily: 'Helvetica',
    backgroundColor: '#FFFFFF',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 16,
    paddingBottom: 10,
    borderBottom: '1px solid #E2E8F0',
  },
  titleBlock: {
    flexDirection: 'column',
  },
  title: {
    fontSize: 14,
    fontFamily: 'Helvetica-Bold',
    color: '#0F766E',
    marginBottom: 3,
  },
  subtitle: {
    fontSize: 8,
    color: '#475569',
  },
  tableHeaderRow: {
    flexDirection: 'row',
    backgroundColor: '#F8FAFC',
    paddingVertical: 6,
    paddingHorizontal: 4,
    borderBottom: '1.5px solid #CBD5E1',
  },
  tableRow: {
    flexDirection: 'row',
    paddingVertical: 5,
    paddingHorizontal: 4,
    borderBottom: '1px solid #E2E8F0',
  },
  tableRowAlt: {
    flexDirection: 'row',
    paddingVertical: 5,
    paddingHorizontal: 4,
    borderBottom: '1px solid #E2E8F0',
    backgroundColor: '#F8FAFC',
  },
  colHeader: {
    fontSize: 8,
    fontFamily: 'Helvetica-Bold',
    color: '#475569',
  },
  col: {
    fontSize: 8,
    color: '#0F172A',
  },
  colMuted: {
    fontSize: 8,
    color: '#94A3B8',  // lighter than standard colMuted — signals "fill here"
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
    color: '#94A3B8',
  },
});

// --- Props ---
interface EthicalExchangePDFProps {
  items: UnmatchedItem[];
  orgName: string;
}

// --- Component ---
export function EthicalExchangePDF({ items, orgName }: EthicalExchangePDFProps) {
  const generatedDate = new Date().toISOString().split('T')[0];

  return (
    <Document title="PharmIQ — Ethical Exchange Listing" author="PharmIQ">
      <Page size="A4" style={styles.page}>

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
        <View style={styles.tableHeaderRow}>
          {COLUMNS.map(col => (
            <Text key={col.header} style={[styles.colHeader, { flex: col.flex }]}>
              {col.header}
            </Text>
          ))}
        </View>

        {/* Data rows (D-06, D-07) */}
        {items.map((item, index) => (
          <View
            key={`${item.sku}-${item.sourceStore}`}
            style={index % 2 === 0 ? styles.tableRow : styles.tableRowAlt}
          >
            {/* Item Name — pre-filled (D-06) */}
            <Text style={[styles.col, { flex: COLUMNS[0].flex }]}>{item.description}</Text>
            {/* Strength — blank (D-07) */}
            <Text style={[styles.colMuted, { flex: COLUMNS[1].flex }]}>____</Text>
            {/* Units/Pkt — blank (D-07) */}
            <Text style={[styles.colMuted, { flex: COLUMNS[2].flex }]}>____</Text>
            {/* Qty — pre-filled as integer SOH (D-06) */}
            <Text style={[styles.col, { flex: COLUMNS[3].flex }]}>{item.soh.toFixed(0)}</Text>
            {/* Expiry — blank (D-07) */}
            <Text style={[styles.colMuted, { flex: COLUMNS[4].flex }]}>____</Text>
            {/* Price ex GST — pre-filled (D-06) */}
            <Text style={[styles.col, { flex: COLUMNS[5].flex }]}>${item.cost.toFixed(2)}</Text>
            {/* State — blank (D-07) */}
            <Text style={[styles.colMuted, { flex: COLUMNS[6].flex }]}>____</Text>
            {/* Cold Chain — blank (D-07) */}
            <Text style={[styles.colMuted, { flex: COLUMNS[7].flex }]}>____</Text>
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
