/**
 * US01522: the vendors' test report upload page. Logic lives in src/modules/testReports.ts (tested; Node's test runner
 * cannot load .tsx and the project has no UI framework yet); the page calls validateUpload before sending the file.
 */
export { TestReportStore, validateUpload, ALLOWED_TYPES, MAX_BYTES, type TestReport, type UploadInput } from "../modules/testReports.ts";
