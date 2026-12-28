// Übergabe der schon gewählten oder aufgenommenen Fotos an „Neuer Beitrag“: Die Auswahl nach dem Plus-Knopf (und die
// Kamera) liefert Dateien, bevor die Seite offen ist. Sie werden hier einmal abgelegt und von der Seite abgeholt –
// danach laufen sie durch denselben Weg wie jedes andere Foto (`processPhoto`, Speichern über `createPost`).
let staged: File[] = [];

export function stagePhotos(files: File[]): void {
  staged = files;
}

/** Holt die abgelegten Fotos und leert die Ablage (nur einmal) */
export function takeStagedPhotos(): File[] {
  const files = staged;
  staged = [];
  return files;
}
