import type { IpcMain, IpcMainEvent, IpcMainInvokeEvent, WebContents } from 'electron';

type IpcEvent = Pick<IpcMainEvent | IpcMainInvokeEvent, 'sender' | 'senderFrame'>;

export function isTrustedIpcEvent(event: IpcEvent, trustedSenders: readonly WebContents[]): boolean {
  return Boolean(
    event.senderFrame &&
      event.senderFrame === event.sender.mainFrame &&
      trustedSenders.includes(event.sender),
  );
}

export function assertTrustedIpcEvent(event: IpcEvent, trustedSenders: readonly WebContents[]): void {
  if (!isTrustedIpcEvent(event, trustedSenders)) {
    throw new Error('IPC request rejected from an untrusted frame');
  }
}

export function createTrustedIpc(ipcMain: IpcMain, getTrustedSenders: () => readonly WebContents[]) {
  return {
    handle(channel: string, listener: (event: IpcMainInvokeEvent, ...args: any[]) => unknown): void {
      ipcMain.handle(channel, (event, ...args) => {
        assertTrustedIpcEvent(event, getTrustedSenders());
        return listener(event, ...args);
      });
    },
    on(channel: string, listener: (event: IpcMainEvent, ...args: any[]) => void): void {
      ipcMain.on(channel, (event, ...args) => {
        if (!isTrustedIpcEvent(event, getTrustedSenders())) return;
        listener(event, ...args);
      });
    },
  };
}
