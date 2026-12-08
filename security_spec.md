# Firestore Security Specification (Shared Login-Free Mode)

## 1. Data Invariants
1. **Default Deny**: Every unmatched path is denied (`allow read, write: if false`).
2. **PII-Free Design**: No user accounts, emails, or personal PII are stored in Firestore (`/users` collection is disabled).
3. **Strict Schema & Key Validation**:
   - `/config/workspace`: Only document ID `'workspace'` is permitted for single-document `get`/`create`/`update`; `list` and `delete` are forbidden.
   - `/vendors/{vendorId}`: All writes validate `isValidId(vendorId)`, strict `keys().hasAll(...)` / `keys().hasOnly(...)` on create, `affectedKeys().hasOnly(...)` on update (allowing either profile/time edits including `lastMinguoTime`, or batch query result updates), and field type/length/regex bounds.
   - `/batches/{batchId}`: Enforces `status == 'running'` and zeroed counters on create, and terminal state locking once `status` becomes `'completed'` or `'partial_error'`.
   - `/batches/{batchId}/items/{itemId}`: Master Gate requires parent `/batches/{batchId}` to exist on `get`/`create`/`update`/`delete`, bounds `records` list to max 50 maps, locks outcome/result fields (`state`, `queryStatus`, `vendorStatusText`, `recordCount`, `records`, `pdfFilename`, `errorMessage`, `taxId`, `name`, `noTaxId`) once `state` is `'completed'` or `'failed'`, and allows only strictly bounded `dataTime` / `completedAt` timestamp corrections when `state == 'completed'`.
4. **Temporal Integrity**: `createdAt == request.time` on create; `updatedAt == request.time` on create and update; `createdAt` immutable on update.
5. **No Open `if true` Rules**: Every read/list/write rule validates document structure, ID format, or parent existence.
