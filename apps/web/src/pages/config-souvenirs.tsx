// Configuration › Souvenirs (EX-30, D-161, D-162, D-168): people, home, places.
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useSaveEntry } from '../components/save-bar.tsx';
import { ConfirmDialog, DateInput, Empty, Field, InfoTip, Loading, Section } from '../components/ui.tsx';
import { del, get, patch, post } from '../lib/api.ts';
import { toast, useAction, useSettings } from '../lib/hooks.ts';
import { fmtAddress } from '../lib/souvenirs.ts';
import type { Settings } from '../lib/types.ts';

interface PersonRow {
  id: string;
  name: string;
  group: 'family' | 'friends' | 'other';
  color: string;
  birthDate: string | null;
  active: boolean;
  alertAfterDays: number | null;
  toConfirm: boolean;
}
interface PlaceRow {
  id: string;
  name: string;
  category: string | null;
  city: string | null;
  uses: number;
}
interface PlaceCandidate {
  name: string;
  city?: string | null;
  address?: string | null;
  lat: number;
  lng: number;
}

const GROUPS: [PersonRow['group'], string][] = [
  ['family', 'Famille'],
  ['friends', 'Amis'],
  ['other', 'Autre'],
];

export function SouvenirsConfig() {
  return (
    <div className="flex flex-col gap-6">
      <PersonsConfig />
      <HomeConfig />
      <PlacesConfig />
    </div>
  );
}

// ---------- Proches (EX-30) ----------

function PersonsConfig() {
  const persons = useQuery({ queryKey: ['persons'], queryFn: () => get<PersonRow[]>('/persons') });
  const [name, setName] = useState('');
  const [group, setGroup] = useState<PersonRow['group']>('friends');
  const add = useAction(() => post('/persons', { name: name.trim(), group }), {
    onSuccess: () => setName(''),
  });
  return (
    <Section
      id="cfg-proches"
      className="cfg-block"
      title="Proches"
      aside="Avec qui tu vis tes souvenirs"
      info={
        <>
          <span className="tip-p">Les personnes que tu peux associer à un souvenir.</span>
          <span className="tip-li">
            <b>Alerte douce</b> : les rapports signalent qu'aucun souvenir n'a été vécu avec elle depuis ce
            nombre de jours ;
          </span>
          <span className="tip-li">
            <b>Inactive</b> : plus proposée à la saisie, ses souvenirs restent.
          </span>
        </>
      }
    >
      {!persons.data ? (
        <Loading />
      ) : (
        <div className="card overflow-hidden">
          {persons.data.map((p) => (
            <PersonLine key={p.id} p={p} />
          ))}
          {persons.data.length === 0 && <Empty>Aucun proche pour l'instant.</Empty>}
        </div>
      )}
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) add.mutate(undefined);
        }}
      >
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nouveau proche (ex. Alice)"
          aria-label="Nouveau proche"
          style={{ flex: '1 1 200px' }}
        />
        <select
          value={group}
          onChange={(e) => setGroup(e.target.value as PersonRow['group'])}
          aria-label="Groupe"
        >
          {GROUPS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <button type="submit" className="btn btn-primary" disabled={!name.trim() || add.isPending}>
          Ajouter
        </button>
      </form>
      {(persons.data?.length ?? 0) > 1 && <MergePersons persons={persons.data ?? []} />}
    </Section>
  );
}

/** D-203: merging, rarely needed, under « Avancé »: the souvenirs of one person go to another. */
function MergePersons({ persons }: { persons: PersonRow[] }) {
  const [fromId, setFromId] = useState('');
  const [intoId, setIntoId] = useState('');
  const merge = useAction(() => post(`/persons/${fromId}/merge`, { intoId }), {
    toast: 'Proches fusionnés.',
    onSuccess: () => {
      setFromId('');
      setIntoId('');
    },
  });
  const from = persons.find((p) => p.id === fromId);
  const into = persons.find((p) => p.id === intoId);
  const options = (exclude: string) =>
    persons
      .filter((p) => p.id !== exclude)
      .map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ));
  return (
    <details>
      <summary className="label-caps cursor-pointer">
        Avancé{' '}
        <InfoTip>
          <b>Fusionner</b> deux proches (un doublon, un surnom) : les souvenirs de la source passent à la
          destination, puis la source disparaît.
        </InfoTip>
      </summary>
      <div className="flex flex-wrap items-center gap-2 pt-3">
        <select value={fromId} onChange={(e) => setFromId(e.target.value)} aria-label="Source">
          <option value="">Source…</option>
          {options(intoId)}
        </select>
        <span style={{ color: 'var(--text-muted)' }}>→</span>
        <select value={intoId} onChange={(e) => setIntoId(e.target.value)} aria-label="Destination">
          <option value="">Destination…</option>
          {options(fromId)}
        </select>
        <button
          type="button"
          className="btn"
          disabled={!fromId || !intoId || merge.isPending}
          onClick={() => merge.mutate(undefined)}
        >
          Fusionner
        </button>
        {from && into && (
          <span className="text-[12px]" style={{ color: 'var(--text-faint)' }}>
            Les souvenirs de {from.name} passeront à {into.name}, puis {from.name} disparaîtra.
          </span>
        )}
      </div>
    </details>
  );
}

function PersonLine({ p }: { p: PersonRow }) {
  const [f, setF] = useState(p);
  const [alert, setAlert] = useState(p.alertAfterDays === null ? '' : String(p.alertAfterDays));
  const [askDelete, setAskDelete] = useState(false);
  const alertDays = alert.trim() === '' ? null : Number(alert);
  const alertOk = alertDays === null || (Number.isInteger(alertDays) && alertDays >= 7 && alertDays <= 3650);
  const dirty =
    f.name !== p.name ||
    f.group !== p.group ||
    f.color !== p.color ||
    f.birthDate !== p.birthDate ||
    f.active !== p.active ||
    alertDays !== p.alertAfterDays;
  // D-203: saved by the bar at the bottom of the tab.
  useSaveEntry(`person-${p.id}`, {
    dirty,
    valid: alertOk && !!f.name.trim(),
    save: () =>
      patch(`/persons/${p.id}`, {
        name: f.name.trim(),
        group: f.group,
        color: f.color,
        birthDate: f.birthDate || null,
        active: f.active,
        alertAfterDays: alertDays,
      }),
  });
  const confirm = useAction(() => patch(`/persons/${p.id}`, { toConfirm: false }), {
    toast: 'Proche confirmé.',
  });
  const remove = useAction(() => del(`/persons/${p.id}`), {
    toast: 'Proche supprimé.',
    onSuccess: () => setAskDelete(false),
  });
  return (
    <div
      className="row-line flex flex-col gap-2"
      style={{ padding: '10px 12px', opacity: f.active ? 1 : 0.6 }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span
          aria-hidden="true"
          className="flex items-center justify-center shrink-0 text-[13px] font-semibold"
          style={{ width: 28, height: 28, borderRadius: 14, background: f.color, color: '#fff' }}
        >
          {(f.name.trim()[0] ?? '?').toLocaleUpperCase('fr')}
        </span>
        <input
          value={f.name}
          onChange={(e) => setF({ ...f, name: e.target.value })}
          aria-label="Nom"
          style={{ flex: '1 1 160px' }}
        />
        <select
          value={f.group}
          onChange={(e) => setF({ ...f, group: e.target.value as PersonRow['group'] })}
          aria-label="Groupe"
        >
          {GROUPS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <input
          type="color"
          value={f.color}
          onChange={(e) => setF({ ...f, color: e.target.value.toUpperCase() })}
          aria-label="Couleur"
          style={{ width: 44, padding: 2 }}
        />
        {p.toConfirm && (
          <span className="chip" style={{ color: 'var(--text-muted)' }}>
            à confirmer
          </span>
        )}
        {p.toConfirm && (
          <button type="button" className="btn btn-sm" onClick={() => confirm.mutate(undefined)}>
            Confirmer
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3 text-[13px]" style={{ color: 'var(--text-muted)' }}>
        <label className="flex items-center gap-1">
          Naissance
          <DateInput value={f.birthDate ?? ''} onChange={(v) => setF({ ...f, birthDate: v || null })} />
        </label>
        <label className="flex items-center gap-1">
          Alerte douce après
          <input
            type="number"
            min={7}
            max={3650}
            value={alert}
            placeholder="—"
            onChange={(e) => setAlert(e.target.value)}
            style={{ width: 76 }}
            aria-invalid={!alertOk}
          />
          jours
        </label>
        <label className="flex items-center gap-1">
          <input
            type="checkbox"
            checked={f.active}
            onChange={(e) => setF({ ...f, active: e.target.checked })}
          />
          Actif
        </label>
        <span className="flex-1" />
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => setAskDelete(true)}>
          Supprimer
        </button>
      </div>
      <ConfirmDialog
        open={askDelete}
        title={`Supprimer ${p.name} ?`}
        onClose={() => setAskDelete(false)}
        onConfirm={() => remove.mutate(undefined)}
        busy={remove.isPending}
      >
        <p>{p.name} ne sera plus associé(e) à aucun souvenir. Les souvenirs eux-mêmes sont conservés.</p>
      </ConfirmDialog>
    </div>
  );
}

// ---------- Lieux : domicile et fournisseur (D-161) ----------

function HomeConfig() {
  const settings = useSettings();
  if (!settings.data) return <Loading />;
  return <HomeForm s={settings.data} />;
}

function HomeForm({ s }: { s: Settings }) {
  const home = s['places.home'];
  const [label, setLabel] = useState(home?.label ?? '');
  const [address, setAddress] = useState(home?.address ?? '');
  const [lat, setLat] = useState(home ? String(home.lat) : '');
  const [lng, setLng] = useState(home ? String(home.lng) : '');
  const [provider, setProvider] = useState(s['places.provider']);
  const [photon, setPhoton] = useState(s['places.photon_url']);
  const [overpass, setOverpass] = useState(s['places.overpass_url']);
  const [nominatim, setNominatim] = useState(s['places.nominatim_url']);
  const [tiles, setTiles] = useState(s['map.tiles_url']);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<PlaceCandidate[] | null>(null);
  const search = useAction(
    () =>
      get<{ candidates: PlaceCandidate[] }>(`/places/search?q=${encodeURIComponent(q.trim())}`).then(
        (r) => r.candidates,
      ),
    { onSuccess: setFound },
  );
  const latN = Number(lat);
  const lngN = Number(lng);
  const valid =
    lat.trim() !== '' &&
    lng.trim() !== '' &&
    Number.isFinite(latN) &&
    Number.isFinite(lngN) &&
    Math.abs(latN) <= 90 &&
    Math.abs(lngN) <= 180;
  const empty = lat.trim() === '' && lng.trim() === '' && !label.trim();
  // D-203: the home and the provider are saved by the bar at the bottom of the tab.
  const homeValue = empty
    ? null
    : { lat: latN, lng: lngN, label: label.trim() || 'Maison', address: address.trim() };
  useSaveEntry('home', {
    dirty: JSON.stringify(homeValue) !== JSON.stringify(home ?? null),
    valid: empty || valid,
    save: () => patch('/settings', { 'places.home': homeValue }),
  });
  const providerValue = {
    'places.provider': provider,
    'places.photon_url': photon.trim(),
    'places.overpass_url': overpass.trim(),
    'places.nominatim_url': nominatim.trim(),
    'map.tiles_url': tiles.trim(),
  };
  useSaveEntry('places-provider', {
    dirty: (Object.keys(providerValue) as (keyof typeof providerValue)[]).some(
      (k) => providerValue[k] !== s[k],
    ),
    save: () => patch('/settings', providerValue),
  });
  const clearHome = () => {
    setLabel('');
    setAddress('');
    setLat('');
    setLng('');
  };
  return (
    <Section
      id="cfg-lieux"
      className="cfg-block"
      title="Lieux"
      aside="Domicile et fournisseur"
      info={
        <>
          <span className="tip-p">
            <b>Le domicile</b> centre les recherches de lieux et le rayon de vie de la carte.
          </span>
          <span className="tip-p">
            Une photo prise à moins de 100 m devient un souvenir « à la maison » : ce lieu reste attaché au
            souvenir, même après un déménagement.
          </span>
        </>
      }
    >
      <div className="cfg-grid">
        <div className="flex flex-col gap-3">
          <Field label="Nom du domicile" hint="Le lieu et le titre des souvenirs pris chez toi.">
            <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Maison" />
          </Field>
          <Field
            label="Adresse"
            hint={
              valid
                ? `${address || 'Position'} · ${latN.toFixed(5)}, ${lngN.toFixed(5)}`
                : 'Cherche ton adresse, puis choisis-la dans la liste.'
            }
          >
            <form
              className="flex flex-wrap gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (q.trim().length >= 2) search.mutate(undefined);
              }}
            >
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="ex. 12 rue des Lilas, Valbourg"
                aria-label="Chercher une adresse"
                style={{ flex: '1 1 220px' }}
              />
              <button type="submit" className="btn" disabled={q.trim().length < 2 || search.isPending}>
                Chercher
              </button>
            </form>
          </Field>
          {found && (
            <div className="card overflow-hidden">
              {found.map((c) => (
                <button
                  type="button"
                  key={`${c.lat},${c.lng},${c.name}`}
                  className="row-line w-full text-left flex flex-col"
                  style={{ padding: '8px 12px' }}
                  onClick={() => {
                    setAddress(
                      c.name === c.address || !c.address
                        ? fmtAddress({ address: c.name, city: c.city })
                        : `${c.name}, ${fmtAddress(c)}`,
                    );
                    setLat(String(c.lat));
                    setLng(String(c.lng));
                    setFound(null);
                    setQ('');
                  }}
                >
                  <span className="text-[14px]">{c.name}</span>
                  <span className="text-[12px]" style={{ color: 'var(--text-faint)' }}>
                    {fmtAddress(c)}
                  </span>
                </button>
              ))}
              {found.length === 0 && <Empty>Aucun résultat.</Empty>}
            </div>
          )}
          <details>
            <summary className="label-caps cursor-pointer">Coordonnées</summary>
            <div className="flex flex-wrap gap-2 pt-2">
              <input
                type="number"
                step="any"
                value={lat}
                onChange={(e) => setLat(e.target.value)}
                placeholder="Latitude"
                aria-label="Latitude"
                style={{ width: 150 }}
              />
              <input
                type="number"
                step="any"
                value={lng}
                onChange={(e) => setLng(e.target.value)}
                placeholder="Longitude"
                aria-label="Longitude"
                style={{ width: 150 }}
              />
            </div>
          </details>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn" disabled={empty} onClick={clearHome}>
              Effacer le domicile
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-3">
          <Field
            label="Fournisseur de lieux"
            info={
              <>
                <span className="tip-p">
                  <b>OpenStreetMap</b> : le nom que tu tapes et la position de tes photos sont envoyés
                  (relayés par ton serveur) aux services publics d'OpenStreetMap.
                </span>
                <span className="tip-p">
                  <b>Aucun</b> : lieux saisis à la main, rien ne sort.
                </span>
                <span className="tip-p">
                  Les adresses des services (Avancé) peuvent viser tes propres instances.
                </span>
              </>
            }
          >
            <select value={provider} onChange={(e) => setProvider(e.target.value as typeof provider)}>
              <option value="osm">OpenStreetMap</option>
              <option value="none">Aucun</option>
            </select>
          </Field>
          <details>
            <summary className="label-caps cursor-pointer">
              Avancé{' '}
              <InfoTip>
                <span className="tip-p">
                  Adresses des services utilisés ; par défaut, les services publics.
                </span>
                <span className="tip-p">
                  Remplace-les par <b>tes instances auto-hébergées</b> : la position de tes photos ne sort
                  plus de chez toi.
                </span>
              </InfoTip>
            </summary>
            <div className="flex flex-col gap-3 pt-3">
              <Field label="Recherche de lieux (Photon)">
                <input value={photon} onChange={(e) => setPhoton(e.target.value)} />
              </Field>
              <Field label="Lieux autour d'un point (Overpass)">
                <input value={overpass} onChange={(e) => setOverpass(e.target.value)} />
              </Field>
              <Field label="Adresses (Nominatim)">
                <input value={nominatim} onChange={(e) => setNominatim(e.target.value)} />
              </Field>
              <Field label="Tuiles de la carte" hint="Avec {z}, {x} et {y}.">
                <input value={tiles} onChange={(e) => setTiles(e.target.value)} />
              </Field>
            </div>
          </details>
        </div>
      </div>
    </Section>
  );
}

// ---------- Lieux mémorisés ----------

function PlacesConfig() {
  const places = useQuery({ queryKey: ['places'], queryFn: () => get<PlaceRow[]>('/places') });
  return (
    <Section
      id="cfg-lieux-memorises"
      className="cfg-block"
      title="Lieux mémorisés"
      aside="Gardés pour être retrouvés sans recherche"
      info={
        <>
          <span className="tip-p">
            Mémorisé <b>la première fois</b> qu'un souvenir s'y rattache.
          </span>
          <span className="tip-p">« Oublier » est refusé tant qu'un souvenir ou une envie l'utilise.</span>
        </>
      }
    >
      {!places.data ? (
        <Loading />
      ) : (
        <div className="card overflow-hidden">
          {places.data.map((p) => (
            <PlaceLine key={p.id} p={p} />
          ))}
          {places.data.length === 0 && <Empty>Aucun lieu mémorisé.</Empty>}
        </div>
      )}
    </Section>
  );
}

function PlaceLine({ p }: { p: PlaceRow }) {
  const [name, setName] = useState(p.name);
  const rename = useAction(() => patch(`/places/${p.id}`, { name: name.trim() }), {
    toast: 'Lieu renommé.',
  });
  const [forgetting, setForgetting] = useState(false);
  const forget = useAction(() => del(`/places/${p.id}`), { toast: 'Lieu oublié.' });
  return (
    <div className="row-line flex flex-wrap items-center gap-2" style={{ padding: '10px 12px' }}>
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        aria-label="Nom du lieu"
        style={{ flex: '1 1 180px' }}
      />
      <span className="text-[12px]" style={{ color: 'var(--text-faint)' }}>
        {[p.category, p.city].filter(Boolean).join(' · ')}
        {p.category || p.city ? ' · ' : ''}
        {p.uses} usage{p.uses > 1 ? 's' : ''}
      </span>
      <button
        type="button"
        className="btn btn-sm"
        disabled={!name.trim() || name.trim() === p.name || rename.isPending}
        onClick={() => rename.mutate(undefined)}
      >
        Renommer
      </button>
      <button type="button" className="btn btn-sm btn-ghost" onClick={() => setForgetting(true)}>
        Oublier
      </button>
      <ConfirmDialog
        open={forgetting}
        title="Oublier ce lieu ?"
        confirmLabel="Oublier"
        busy={forget.isPending}
        onClose={() => setForgetting(false)}
        onConfirm={() => forget.mutate(undefined)}
      >
        « {p.name} » est effacé des lieux mémorisés. Un lieu encore utilisé par un souvenir ou une envie ne
        peut pas l'être.
      </ConfirmDialog>
    </div>
  );
}
