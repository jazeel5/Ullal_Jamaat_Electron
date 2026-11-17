const sessionKeys = ['Token', 'admin', 'familyDetail', 'kariyaDetail', 'mohallaDetail', 'Population'];

export async function clearClientSession({ storage, ipcRenderer, clearState }) {
  let failure;
  try {
    if (ipcRenderer) {
      const result = await ipcRenderer.invoke('clear-token');
      if (result === false || result?.success === false) throw new Error('Could not clear the saved desktop session.');
    }
  } catch (error) { failure = error; }
  finally {
    for (const key of sessionKeys) storage.removeItem(key);
    clearState();
  }
  return failure ? { success: false, message: failure.message } : { success: true };
}
