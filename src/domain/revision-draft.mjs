// A content token is independent of the assignment version. The SQL write must
// also compare the exact previous payload so two concurrent writes cannot win.
export async function draftToken(payload) {
  if (payload == null) return null;
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,'0')).join('');
}
export const draftConflict = 'Черновик изменён в другой вкладке или на другом устройстве. Сравни значения перед сохранением.';
