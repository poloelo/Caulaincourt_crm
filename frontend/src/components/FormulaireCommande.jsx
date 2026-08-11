import { useMemo, useState } from 'react';
import { api } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useReferentiel } from '../lib/ReferentielContext.jsx';
import { Alerte, Bouton, Champ, Modale } from './ui.jsx';
import { dateDuJour, formatPrix } from '../lib/format.js';

// Identifiant de ligne, utilisé comme seule clé React.
// Volontairement pas `crypto.randomUUID()` : cette API n'existe que dans un
// contexte sécurisé (HTTPS ou localhost). Le front étant servi en HTTP simple
// sur le réseau de la boutique, elle vaut `undefined` depuis tout poste autre
// que celui qui héberge le serveur, et le formulaire plantait au montage.
// Un compteur suffit : la clé n'a besoin d'être unique que dans ce composant.
let compteurLignes = 0;

const ligneVide = () => ({
  cle: `ligne-${(compteurLignes += 1)}`,
  collection_id: '',
  modele_id: '',
  modele_libelle: '',
  collection: '',
  forme: '',
  type_patine: '',
  matiere: '',
  pointure: '',
  prix: '',
  mto: false,
  hors_catalogue: false,
  notes: '',
});

/**
 * Nouvelle commande : une ou plusieurs paires partageant client, date d'achat,
 * boutique et référence Shopify.
 *
 * La forme (last) est un menu déroulant alimenté par la taxonomie de la
 * collection du modèle choisi — même principe que le sélecteur de modèle.
 * Le champ « couleur » a été retiré au profit de la forme (cf. DECISIONS.md #7).
 */
export default function FormulaireCommande({ client, onFermer, onCree }) {
  const { estAdmin, utilisateur } = useAuth();
  const { modeles, collections, boutiques, patines, matieres } = useReferentiel();

  const [enTete, setEnTete] = useState({
    date_achat: dateDuJour(),
    reference_shopify: '',
    notes: '',
    boutique_vente_id: estAdmin
      ? (client.boutique_referente_id ?? boutiques[0]?.id ?? '')
      : utilisateur.boutique_id,
  });
  const [lignes, setLignes] = useState([ligneVide()]);
  const [erreur, setErreur] = useState(null);
  const [envoi, setEnvoi] = useState(false);

  const collectionParNom = useMemo(
    () => new Map(collections.map((c) => [c.nom, c])),
    [collections],
  );

  const majEnTete = (champ) => (e) => setEnTete({ ...enTete, [champ]: e.target.value });

  const majLigne = (cle, modifications) => setLignes(
    (actuelles) => actuelles.map((l) => (l.cle === cle ? { ...l, ...modifications } : l)),
  );

  const choisirModele = (ligne, valeur) => {
    const modele = modeles.find((m) => String(m.id) === valeur);
    majLigne(ligne.cle, {
      modele_id: valeur,
      modele_libelle: modele?.nom ?? '',
      collection: modele?.collection ?? '',
      // Le prix indicatif du site est pré-rempli, modifiable (remise, MTO…).
      prix: modele?.prix_indicatif_min != null ? String(modele.prix_indicatif_min) : ligne.prix,
      // La forme dépend de la collection : elle ne survit pas à un changement.
      forme: '',
    });
  };

  const soumettre = async (e) => {
    e.preventDefault();
    setEnvoi(true);
    setErreur(null);
    try {
      const reponse = await api.creerCommande({
        client_id: client.id,
        date_achat: enTete.date_achat,
        reference_shopify: enTete.reference_shopify || null,
        notes: enTete.notes || null,
        boutique_vente_id: Number(enTete.boutique_vente_id),
        paires: lignes.map((l) => ({
          modele_id: l.hors_catalogue || !l.modele_id ? null : Number(l.modele_id),
          modele_libelle: l.modele_libelle || null,
          collection: l.collection || null,
          forme: l.forme || null,
          type_patine: l.type_patine || null,
          matiere: l.matiere || null,
          pointure: l.pointure || null,
          prix: l.prix === '' ? null : Number(l.prix),
          mto: l.mto,
          notes: l.notes || null,
        })),
      });
      onCree(reponse);
    } catch (err) {
      setErreur(err.message);
      setEnvoi(false);
    }
  };

  const total = lignes.reduce((somme, l) => somme + (Number(l.prix) || 0), 0);

  return (
    <Modale titre="Nouvelle commande" onFermer={onFermer} large>
      <form onSubmit={soumettre}>
        <Alerte>{erreur}</Alerte>

        <div className="grille-form">
          <Champ label="Date d’achat *">
            <input type="date" value={enTete.date_achat} onChange={majEnTete('date_achat')} required />
          </Champ>
          <Champ label="Référence Shopify" aide="Commune à toute la commande.">
            <input
              value={enTete.reference_shopify}
              onChange={majEnTete('reference_shopify')}
              placeholder="#CAUL-1234"
            />
          </Champ>
          {estAdmin && (
            <Champ label="Boutique de vente">
              <select value={enTete.boutique_vente_id} onChange={majEnTete('boutique_vente_id')}>
                {boutiques.map((b) => <option key={b.id} value={b.id}>{b.nom}</option>)}
              </select>
            </Champ>
          )}
        </div>

        <div className="lignes-commande">
          {lignes.map((ligne, index) => {
            const modeleChoisi = modeles.find((m) => String(m.id) === ligne.modele_id);
            const modelesFiltres = ligne.collection_id
              ? modeles.filter((m) => String(m.collection_id) === ligne.collection_id)
              : modeles;
            const formes = collectionParNom.get(ligne.collection)?.formes ?? [];

            return (
              <fieldset className="ligne-commande" key={ligne.cle}>
                <legend>
                  Paire {index + 1}
                  {lignes.length > 1 && (
                    <button
                      type="button"
                      className="ligne-commande__retirer"
                      onClick={() => setLignes(lignes.filter((l) => l.cle !== ligne.cle))}
                      aria-label={`Retirer la paire ${index + 1}`}
                    >
                      Retirer
                    </button>
                  )}
                </legend>

                <div className="grille-form">
                  <Champ label="Collection">
                    <select
                      value={ligne.collection_id}
                      onChange={(e) => majLigne(ligne.cle, {
                        collection_id: e.target.value, modele_id: '', forme: '', collection: '',
                      })}
                    >
                      <option value="">Toutes les collections</option>
                      {collections.map((c) => (
                        <option key={c.id} value={c.id}>{c.nom} ({c.nb_modeles})</option>
                      ))}
                    </select>
                  </Champ>

                  {ligne.hors_catalogue ? (
                    <Champ label="Modèle (saisie libre) *">
                      <input
                        value={ligne.modele_libelle}
                        onChange={(e) => majLigne(ligne.cle, { modele_libelle: e.target.value })}
                        required
                      />
                    </Champ>
                  ) : (
                    <Champ
                      label="Modèle *"
                      aide={modeleChoisi
                        ? `${modeleChoisi.collection} · ${formatPrix(modeleChoisi.prix_indicatif_min)}`
                        : `${modelesFiltres.length} modèles au catalogue`}
                    >
                      <select
                        value={ligne.modele_id}
                        onChange={(e) => choisirModele(ligne, e.target.value)}
                        required
                      >
                        <option value="">— Choisir un modèle —</option>
                        {modelesFiltres.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.nom}{ligne.collection_id ? '' : ` — ${m.collection}`}
                          </option>
                        ))}
                      </select>
                    </Champ>
                  )}

                  <Champ
                    label="Forme"
                    aide={ligne.collection
                      ? `${formes.length} formes pour ${ligne.collection}`
                      : 'Choisissez d’abord un modèle'}
                  >
                    <select
                      value={ligne.forme}
                      onChange={(e) => majLigne(ligne.cle, { forme: e.target.value })}
                      disabled={formes.length === 0}
                    >
                      <option value="">— Non renseignée —</option>
                      {formes.map((f) => <option key={f} value={f}>{f}</option>)}
                    </select>
                  </Champ>

                  <Champ label="Type de patine">
                    <input
                      list="ref-patines"
                      value={ligne.type_patine}
                      onChange={(e) => majLigne(ligne.cle, { type_patine: e.target.value })}
                    />
                  </Champ>

                  <Champ label="Matière">
                    <input
                      list="ref-matieres"
                      value={ligne.matiere}
                      onChange={(e) => majLigne(ligne.cle, { matiere: e.target.value })}
                    />
                  </Champ>

                  <Champ label="Pointure">
                    <input
                      value={ligne.pointure}
                      onChange={(e) => majLigne(ligne.cle, { pointure: e.target.value })}
                    />
                  </Champ>

                  <Champ label="Prix payé (€)">
                    <input
                      type="number" step="1" min="0"
                      value={ligne.prix}
                      onChange={(e) => majLigne(ligne.cle, { prix: e.target.value })}
                    />
                  </Champ>
                </div>

                <div className="ligne-commande__cases">
                  <label className="case">
                    <input
                      type="checkbox"
                      checked={ligne.hors_catalogue}
                      onChange={(e) => majLigne(ligne.cle, { hors_catalogue: e.target.checked })}
                    />
                    <span>Modèle hors catalogue</span>
                  </label>
                  <label className="case">
                    <input
                      type="checkbox"
                      checked={ligne.mto}
                      onChange={(e) => majLigne(ligne.cle, { mto: e.target.checked })}
                    />
                    <span>MTO (fabrication sur commande)</span>
                  </label>
                </div>

                {ligne.mto && (
                  <p className="note-info">
                    Paire MTO : un rappel <strong>fournisseur</strong> sera créé à la place du
                    rappel de soin, au délai fournisseur configuré.
                  </p>
                )}
              </fieldset>
            );
          })}
        </div>

        <datalist id="ref-patines">{patines.map((v) => <option key={v} value={v} />)}</datalist>
        <datalist id="ref-matieres">{matieres.map((v) => <option key={v} value={v} />)}</datalist>

        <div className="commande__pied">
          <Bouton onClick={() => setLignes([...lignes, ligneVide()])}>+ Ajouter une paire</Bouton>
          <span className="commande__total">
            {lignes.length} paire{lignes.length > 1 ? 's' : ''} · total {formatPrix(total)}
          </span>
        </div>

        <Champ label="Notes de commande">
          <textarea rows="2" value={enTete.notes} onChange={majEnTete('notes')} />
        </Champ>

        <div className="modale__actions">
          <Bouton onClick={onFermer}>Annuler</Bouton>
          <Bouton variante="primaire" type="submit" disabled={envoi}>
            {envoi ? 'Enregistrement…' : 'Enregistrer la commande'}
          </Bouton>
        </div>
      </form>
    </Modale>
  );
}
