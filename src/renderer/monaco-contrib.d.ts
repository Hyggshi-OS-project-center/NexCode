/**
 * Type declarations for monaco-editor ESM sub-modules whose .d.ts
 * files ship as `export {}` or omitted in monaco-editor 0.55+.
 */
declare module 'monaco-editor/language/css/monaco.contribution';
declare module 'monaco-editor/language/html/monaco.contribution';
declare module 'monaco-editor/language/json/monaco.contribution';
declare module 'monaco-editor/editor/editor.worker?worker' {
  const worker: { new (): Worker };
  export default worker;
}
declare module 'monaco-editor/language/css/css.worker?worker' {
  const worker: { new (): Worker };
  export default worker;
}
declare module 'monaco-editor/language/html/html.worker?worker' {
  const worker: { new (): Worker };
  export default worker;
}
declare module 'monaco-editor/language/json/json.worker?worker' {
  const worker: { new (): Worker };
  export default worker;
}
declare module 'monaco-editor/language/typescript/ts.worker?worker' {
  const worker: { new (): Worker };
  export default worker;
}
declare module 'monaco-editor/language/typescript/monaco.contribution' {
  import type { Uri } from 'monaco-editor';

  /** Worker client returned by the TypeScript language-service worker factory. */
  interface TsWorkerClient {
    getNavigationTree(fileName: string): Promise<unknown>;
    [key: string]: unknown;
  }

  type WorkerFactory = (uri: Uri) => Promise<TsWorkerClient>;

  export function getTypeScriptWorker(): Promise<WorkerFactory>;
  export function getJavaScriptWorker(): Promise<WorkerFactory>;
}