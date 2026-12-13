// Fischarten-Profile und Fotos aus app/data/species (eigene JS-Chunks, wie die Rechtsdaten). Beides wird vor der Anzeige
// gegen das Schema geprüft; fehlt oder ist eine Datei kaputt, zeigt die App die Art ohne Profil bzw. ohne Foto.
import { useEffect, useState } from 'react';
import {
  ProfilesFileSchema,
  SpeciesPhotosFileSchema,
  type ProfilesFile,
  type SpeciesPhotosFile,
} from '../domain/speciesProfile';

// Ohne Typparameter: mit `glob<…>(` erkennt Vite den Aufruf nicht und liefert {}.
const files: Record<string, () => Promise<unknown>> = import.meta.glob('../../data/species/*.json', {
  import: 'default',
});

export interface SpeciesData {
  profiles: ProfilesFile | undefined;
  photos: SpeciesPhotosFile | undefined;
}

let cache: Promise<SpeciesData> | undefined;

export function loadSpeciesData(): Promise<SpeciesData> {
  cache ??= (async () => {
    const read = async <T>(name: string, parse: (v: unknown) => T | undefined): Promise<T | undefined> => {
      try {
        const load = files[`../../data/species/${name}.json`];
        return load ? parse(await load()) : undefined;
      } catch {
        return undefined;
      }
    };
    const [profiles, photos] = await Promise.all([
      read('profiles', (v) => {
        const r = ProfilesFileSchema.safeParse(v);
        return r.success ? r.data : undefined;
      }),
      read('photos', (v) => {
        const r = SpeciesPhotosFileSchema.safeParse(v);
        return r.success ? r.data : undefined;
      }),
    ]);
    return { profiles, photos };
  })();
  return cache;
}

/** undefined, solange geladen wird */
export function useSpeciesData(): SpeciesData | undefined {
  const [data, setData] = useState<SpeciesData>();
  useEffect(() => {
    let live = true;
    void loadSpeciesData().then((d) => live && setData(d));
    return () => {
      live = false;
    };
  }, []);
  return data;
}
