# Development TODOs - Pharmacy Stock Transfer Tool

A prioritized list of improvements and feature enhancements for the application.

---

## Priority 1: CSV Header Flexibility (Core Data Handling)

### Task 1.1: Extend CSV header matching to accept multiple header variants
**Status:** Completed
**Description:** Update the CSV parsing logic to accept multiple header name variations to improve user experience and reduce errors.

**Current issue:** Only exact header matches work (`Item Code`, `ROU Value`, `Store`, `Ranged`, `Item Description`, `SOH`, `Cost Ex`). Users with slightly different column names (e.g., `SKU`, `ItemCode`, `Qty`, `Unit Cost`) will receive "headers not found" errors.

**Proposed solution:**
- Update `stock_transfer_project/api/views.py` — `find_header_row()` function to use fuzzy matching or alias mapping.
- Define header aliases:
  - `Item Code` → also accept: `SKU`, `ItemCode`, `Item Code`, `Code`, `Product Code`
  - `ROU Value` → also accept: `ROU`, `Usage Rate`, `Sales Rate`, `Rate of Usage`
  - `Item Description` → also accept: `Description`, `Desc`, `Product Name`
  - `SOH` → also accept: `Stock on Hand`, `Quantity`, `Qty`, `Quantity on Hand`
  - `Cost Ex` → also accept: `Cost`, `Unit Cost`, `Price`, `Cost Excl`
  - `Store` → also accept: `Location`, `Store Name`
  - `Ranged` → also accept: `Is Ranged`, `Ranged Item`, `Range Flag`
- Add header mapping logic to normalize incoming headers before processing.
- Update README to document accepted header variants.

**Files to modify:**
- `stock_transfer_project/api/views.py` (update `find_header_row()` function)
- `dead-stock-tranfer-app/README.md` (update CSV formats section)

---

## Priority 2: File Type Support (User Experience)

### Task 2.1: Add Excel (.xlsx) file upload support
**Status:** Completed
**Description:** Extend the backend to accept both CSV and Excel files (.xlsx).

**Proposed solution:**
- Install `openpyxl` package in backend (`pip install openpyxl`).
- Update `stock_transfer_project/api/views.py` to detect file type (CSV vs XLSX) by extension or MIME type.
- Add a helper function to load XLSX files into pandas DataFrame (similar to CSV logic).
- Update frontend file upload inputs to accept `.csv, .xlsx` file types.
- Test with sample Excel files.

**Files to modify:**
- `stock_transfer_project/requirements.txt` (add `openpyxl`)
- `stock_transfer_project/api/views.py` (add XLSX parsing logic)
- `dead-stock-tranfer-app/src/App.js` (update file input accept attribute)
- `dead-stock-tranfer-app/README.md` (update supported file types documentation)

**Considerations:**
- Store sheet name assumption (e.g., first sheet vs. a specific sheet name).
- Error handling for malformed Excel files.

---

## Priority 3: User Interface Improvements

### Task 3.1: Add checkboxes to transfer suggestions table for item selection
**Status:** Completed
**Description:** Allow users to select which suggested items they want to include in the transfer list and export.

**Proposed solution:**
- Add a checkbox column to the transfer suggestions table (leftmost column, before SKU).
- Maintain selected items state in React (`selectedItems` state).
- Update `totalTransferCost` calculation to include only selected items.
- Update PDF export to include only selected items.
- Add "Select All" / "Deselect All" buttons above the table.
- Add a "Clear Selection" button next to other action buttons.
- Persist selection state during filtering (e.g., ranged-only filter should not clear checked items).

**Files to modify:**
- `dead-stock-tranfer-app/src/App.js` (add checkbox state, handlers, and rendering logic)

**UI/UX Notes:**
- Checkboxes should be sticky (remain visible when scrolling vertically in the virtualized table).
- Visual feedback for selected rows (e.g., highlight background color).
- Show count of selected items: "X of Y items selected".

---

### Task 3.2: Improve table styling and visual hierarchy
**Status:** Completed
**Description:** Enhance the visual appearance and usability of the transfer suggestions table.

**Proposed solution:**
- Improve row spacing and padding for better readability.
- Add subtle row hover effects with background color changes.
- Make column headers sticky at the top of the scrollable table (already partially done).
- Consider adding a mini legend or tooltip explaining column meanings (e.g., "ROU = Rate of Usage").
- Improve mobile responsiveness (consider column visibility on smaller screens).

**Files to modify:**
- `dead-stock-tranfer-app/src/App.css` (styling updates)
- `dead-stock-tranfer-app/src/App.js` (conditional styling for selected rows)

---

### Task 3.3: Add data export options (CSV and Excel in addition to PDF)
**Status:** Not Started  
**Description:** Let users export selected transfer suggestions in multiple formats.

**Proposed solution:**
- Create export handlers for CSV format.
- Create export handlers for Excel (.xlsx) format using a library like `sheetjs` or `xlsx`.
- Update export buttons in the UI to offer a dropdown: "Export as PDF", "Export as CSV", "Export as Excel".
- Ensure exports include only selected items (from Task 3.1).

**Files to modify:**
- `dead-stock-tranfer-app/src/App.js` (add export handlers)
- `dead-stock-tranfer-app/package.json` (add export libraries if needed)

---

## Priority 4: Backend Robustness

### Task 4.1: Improve error handling and validation
**Status:** Not Started  
**Description:** Add comprehensive error messages and input validation.

**Proposed solution:**
- Validate CSV structure before processing (check for empty files, malformed rows).
- Add detailed error messages for common issues (e.g., duplicate SKU/store combinations).
- Implement file size limits (warn users if file is very large).
- Add logging for failed uploads to aid debugging.
- Return structured error responses with specific field-level validation errors.

**Files to modify:**
- `stock_transfer_project/api/views.py` (add validation and error handling)

---

### Task 4.2: Add backend unit tests
**Status:** Not Started  
**Description:** Create tests for CSV parsing, header matching, and matching logic.

**Proposed solution:**
- Create test CSV samples with edge cases (missing headers, empty files, invalid data types).
- Write tests for `find_header_row()` with various header name variations.
- Write tests for the matching algorithm with known inputs/outputs.
- Test XLSX parsing (once Task 2.1 is complete).
- Achieve >80% code coverage for `api/views.py`.

**Files to create:**
- `stock_transfer_project/api/test_views.py`
- `stock_transfer_project/api/test_models.py` (if needed)

---

## Priority 5: Documentation and Configuration

### Task 5.1: Create requirements.txt for backend dependencies
**Status:** Not Started  
**Description:** Document all backend Python dependencies for easy reproducibility.

**Files to create:**
- `stock_transfer_project/requirements.txt`

**Content (example):**
```
Django>=3.2,<5.0
pandas>=1.3.0
openpyxl>=3.0.0
```

---

### Task 5.2: Create sample data files for testing
**Status:** Completed
**Description:** Provide example CSV and Excel files so users can quickly test the app without preparing their own data.

**Proposed solution:**
- Create `sample-data/` directory at the repo root.
- Add `sample_sales_data.csv` with example sales records (4 stores, ~20 SKUs).
- Add `sample_deadstock_data.csv` with example dead stock from one store.
- Add `sample_sales_data.xlsx` (Excel version of the CSV).
- Add a `sample-data/README.md` explaining the sample data and how to use it for testing.

**Files to create:**
- `sample-data/sample_sales_data.csv`
- `sample-data/sample_deadstock_data.csv`
- `sample-data/sample_sales_data.xlsx`
- `sample-data/README.md`

---

### Task 5.3: Add development environment setup guide
**Status:** Completed
**Description:** Create a `.env.example` file and document environment variable setup.

**Proposed solution:**
- Create `.env.example` files for both frontend and backend.
- Document all required and optional environment variables.
- Add instructions for setting up Firebase (if using it).
- Create `SETUP.md` with step-by-step development environment setup.

**Files to create:**
- `dead-stock-tranfer-app/.env.example`
- `stock_transfer_project/.env.example`
- `SETUP.md`

---

## Priority 6: Additional Features (Future Enhancements)

### Task 6.1: Add filtering and sorting improvements
**Status:** Not Started  
**Description:** Enhance the current filtering and sorting capabilities.

**Proposed solution:**
- Add filter by store (show suggestions only from specific stores).
- Add filter by sell-through time range (e.g., show items that sell in 3-6 months).
- Add filter by minimum ROU value.
- Persist filter settings to localStorage.
- Add a "Reset Filters" button.

**Files to modify:**
- `dead-stock-tranfer-app/src/App.js` (add filter state and logic)

---

### Task 6.2: Add bulk action support
**Status:** Not Started  
**Description:** Allow users to perform bulk actions on selected items.

**Proposed solution:**
- "Copy selected items to clipboard" (formatted for pasting into spreadsheet).
- "Email selected items" (generate shareable link or email body).
- "Mark as reviewed" (if implementing a tracking system).

**Files to modify:**
- `dead-stock-tranfer-app/src/App.js` (add bulk action handlers)

---

### Task 6.3: Add audit/history tracking
**Status:** Not Started  
**Description:** Keep a log of uploads and transfers for auditing and analytics.

**Proposed solution:**
- Create a new `UploadHistory` or `Transfer` model in Django.
- Log each upload event (file name, timestamp, user, rows processed).
- Log each transfer action (which items were transferred, when, by whom).
- Add a simple audit view to the admin panel.

**Files to create:**
- `stock_transfer_project/api/models.py` (add new model)
- `stock_transfer_project/api/views.py` (add logging logic)

---

### Task 6.4: Multi-store comparison view
**Status:** Not Started  
**Description:** Let users see a comparison view of stock levels across stores for a specific SKU.

**Proposed solution:**
- Add a "Stock Comparison" view that shows all stores' ROU and availability for a selected SKU.
- Use charts/graphs to visualize the data.
- Allow users to drill down from the suggestions table.

**Files to create:**
- `dead-stock-tranfer-app/src/components/StockComparisonView.js` (new component)

---

## Summary Table

| Priority | Task ID | Feature | Status | Effort |
|----------|---------|---------|--------|--------|
| 1 | 1.1 | CSV header flexibility | Not Started | Medium |
| 2 | 2.1 | Excel file support | Not Started | Medium |
| 3 | 3.1 | Item selection checkboxes | Not Started | Medium |
| 3 | 3.2 | UI/styling improvements | Not Started | Low |
| 3 | 3.3 | CSV/Excel export | Not Started | Medium |
| 4 | 4.1 | Error handling | Not Started | Low |
| 4 | 4.2 | Backend unit tests | Not Started | Medium |
| 5 | 5.1 | Requirements.txt | Not Started | Low |
| 5 | 5.2 | Sample data files | Not Started | Low |
| 5 | 5.3 | Dev setup guide | Not Started | Low |
| 6 | 6.1 | Enhanced filtering | Not Started | Medium |
| 6 | 6.2 | Bulk actions | Not Started | Low |
| 6 | 6.3 | Audit tracking | Not Started | Medium |
| 6 | 6.4 | Multi-store comparison | Not Started | High |

---

## Notes

- **Quick wins (start here):** Tasks 5.1, 5.2, 5.3, 3.2 — these improve documentation and UX with minimal code changes.
- **High impact:** Tasks 1.1, 3.1, 2.1 — these directly improve user experience and reduce friction.
- **Testing strategy:** Once Priority 1 and 2 are complete, implement Task 4.2.
- **Maintenance:** Review and update this list every sprint or monthly.
