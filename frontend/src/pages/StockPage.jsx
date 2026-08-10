import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useReferentiel } from '../lib/ReferentielContext.jsx';
import {
  Alerte, Badge, Bouton, Carte, Champ, Chargement, Modale, Vide,
} from '../components/ui.jsx';

const LIBELLE_CATEGORIE = {
  teinture: 'Teinture',
  creme: 'Crème',
  cirage: 'Cirage',
  accessoire: 'Accessoire',
};

function ModaleArticle({ article = null, boutiqueParDefaut, onFermer, onEnregistre }) {
  const { estAdmin, utilisateur } = useAuth();
  const { boutiques } = useReferentiel();
  const edition = article !== null;
  const [form, setForm] = useState({
    nom: article?.nom ?? '',
    categorie: article?.categorie ?? 'teinture',
    quantite: String(article?.quantite ?? 0),
    unite: article?.unite ?? '',
    seuil_alerte: article?.seuil_alerte != null ? String(article.seuil_alerte) : '',
    note: article?.note ?? '',
    // Un admin n'a pas de boutique : le stock est toujours celui d'un point de
    // vente, il doit donc le désigner. Un vendeur est ramené à sa boutique.
    boutique_id: article?.boutique_id
      ?? (estAdmin ? (boutiqueParDefaut ?? boutiques[0]?.id ?? '') : utilisateur.boutique_id),
  });
  const [erreur, setErreur] = useState(null);
  const [envoi, setEnvoi] = useState(false);
  const maj = (champ) => (e) => setForm({ ...form, [champ]: e.target.value });

  const soumettre = async (e) => {
    e.preventDefault();
    setEnvoi(true);
    setErreur(null);
    const donnees = {
      nom: form.nom,
      categorie: form.categorie,
      quantite: Number(form.quantite),
      unite: form.unite || null,
      seuil_alerte: form.seuil_alerte === '' ? null : Number(form.seuil_alerte),
      note: form.note || null,
    };
    try {
      if (edition) await api.majArticle(article.id, donnees);
      else await api.creerArticle({ ...donnees, boutique_id: Number(form.boutique_id) });
      onEnregistre();
    } catch (err) {
      setErreur(err.message);
      setEnvoi(false);
    }
  };

  return (
    <Modale titre={edition ? 'Modifier l’article' : 'Nouvel article'} onFermer={onFermer}>
      <form onSubmit={soumettre}>
        <Alerte>{erreur}</Alerte>
        <div className="grille-form">
          <Champ label="Nom *">
            <input value={form.nom} onChange={maj('nom')} required placeholder="Crème surfine cognac" />
          </Champ>
          <Champ label="Catégorie *">
            <select value={form.categorie} onChange={maj('categorie')}>
              {Object.entries(LIBELLE_CATEGORIE).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </Champ>
          <Champ label="Quantité *">
            <input type="number" min="0" value={form.quantite} onChange={maj('quantite')} required />
          </Champ>
          <Champ label="Unité">
            <input value={form.unite} onChange={maj('unite')} placeholder="pot, flacon, paire…" />
          </Champ>
          <Champ label="Seuil d’alerte" aide="Laisser vide pour ne pas être alerté.">
            <input type="number" min="0" value={form.seuil_alerte} onChange={maj('seuil_alerte')} />
          </Champ>
          {estAdmin && !edition && (
            <Champ label="Boutique *">
              <select value={form.boutique_id} onChange={maj('boutique_id')} required>
                {boutiques.map((b) => <option key={b.id} value={b.id}>{b.nom}</option>)}
              </select>
            </Champ>
          )}
        </div>
        <Champ label="Note">
          <textarea rows="2" value={form.note} onChange={maj('note')} />
        </Champ>
        <div className="modale__actions">
          <Bouton onClick={onFermer}>Annuler</Bouton>
          <Bouton variante="primaire" type="submit" disabled={envoi}>
            {envoi ? 'Enregistrement…' : 'Enregistrer'}
          </Bouton>
        </div>
      </form>
    </Modale>
  );
}

export default function StockPage() {
  const { estAdmin } = useAuth();
  const { boutiques } = useReferentiel();
  const [filtres, setFiltres] = useState({ categorie: '', boutique_id: '', sous_seuil: false });
  const [donnees, setDonnees] = useState(null);
  const [erreur, setErreur] = useState(null);
  const [modale, setModale] = useState(null);
  const [enCours, setEnCours] = useState(null);

  const charger = useCallback(async () => {
    try {
      const params = { categorie: filtres.categorie };
      if (estAdmin && filtres.boutique_id) params.boutique_id = filtres.boutique_id;
      if (filtres.sous_seuil) params.sous_seuil = 'true';
      setDonnees(await api.stock(params));
    } catch (e) {
      setErreur(e.message);
    }
  }, [estAdmin, filtres]);

  useEffect(() => { charger(); }, [charger]);

  /** Ajustement rapide de la quantité, sans passer par le formulaire. */
  const ajuster = async (article, delta) => {
    const quantite = Math.max(0, article.quantite + delta);
    if (quantite === article.quantite) return;
    setEnCours(article.id);
    setErreur(null);
    try {
      await api.majArticle(article.id, { quantite });
      await charger();
    } catch (e) {
      setErreur(e.message);
    } finally {
      setEnCours(null);
    }
  };

  const supprimer = async (article) => {
    if (!window.confirm(`Retirer « ${article.nom} » du stock ?`)) return;
    try {
      await api.supprimerArticle(article.id);
      await charger();
    } catch (e) {
      setErreur(e.message);
    }
  };

  return (
    <div className="page">
      <div className="page__entete">
        <div>
          <h1>Stock d’atelier</h1>
          <p className="page__sous-titre">
            Teintures, crèmes, cirages et accessoires
            {donnees ? ` · ${donnees.articles.length} article${donnees.articles.length > 1 ? 's' : ''}` : ''}
            {donnees?.nb_alertes > 0 ? ` · ${donnees.nb_alertes} sous le seuil` : ''}
          </p>
        </div>
        <Bouton variante="primaire" onClick={() => setModale({})}>+ Nouvel article</Bouton>
      </div>

      <Carte className="carte--filtres">
        <div className="filtres">
          <label className="filtre">
            <span>Catégorie</span>
            <select
              value={filtres.categorie}
              onChange={(e) => setFiltres({ ...filtres, categorie: e.target.value })}
            >
              <option value="">Toutes</option>
              {Object.entries(LIBELLE_CATEGORIE).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>

          {estAdmin && (
            <label className="filtre">
              <span>Boutique</span>
              <select
                value={filtres.boutique_id}
                onChange={(e) => setFiltres({ ...filtres, boutique_id: e.target.value })}
              >
                <option value="">Toutes</option>
                {boutiques.map((b) => <option key={b.id} value={b.id}>{b.nom}</option>)}
              </select>
            </label>
          )}

          <label className="case case--filtre">
            <input
              type="checkbox"
              checked={filtres.sous_seuil}
              onChange={(e) => setFiltres({ ...filtres, sous_seuil: e.target.checked })}
            />
            <span>Uniquement sous le seuil</span>
          </label>
        </div>
      </Carte>

      <Alerte onFermer={() => setErreur(null)}>{erreur}</Alerte>

      {!donnees ? <Chargement /> : donnees.articles.length === 0 ? (
        <Vide titre="Aucun article">Ajoutez les consommables suivis par l’atelier.</Vide>
      ) : (
        <div className="table-conteneur">
          <table className="table">
            <thead>
              <tr>
                <th>Article</th>
                <th>Catégorie</th>
                <th>Quantité</th>
                <th>Seuil</th>
                {estAdmin && <th>Boutique</th>}
                <th>État</th>
                <th className="table__actions">Actions</th>
              </tr>
            </thead>
            <tbody>
              {donnees.articles.map((a) => (
                <tr key={a.id} className={a.sous_seuil ? 'ligne--retard' : ''}>
                  <td>
                    <strong>{a.nom}</strong>
                    {a.note && <div className="cellule__secondaire">{a.note}</div>}
                  </td>
                  <td>{LIBELLE_CATEGORIE[a.categorie]}</td>
                  <td>
                    <div className="quantite">
                      <button
                        type="button" className="quantite__bouton" disabled={enCours === a.id || a.quantite === 0}
                        onClick={() => ajuster(a, -1)} aria-label={`Retirer une unité de ${a.nom}`}
                      >
                        −
                      </button>
                      <span className="quantite__valeur">{a.quantite}{a.unite ? ` ${a.unite}` : ''}</span>
                      <button
                        type="button" className="quantite__bouton" disabled={enCours === a.id}
                        onClick={() => ajuster(a, 1)} aria-label={`Ajouter une unité de ${a.nom}`}
                      >
                        +
                      </button>
                    </div>
                  </td>
                  <td className="cellule__secondaire">{a.seuil_alerte ?? '—'}</td>
                  {estAdmin && <td>{a.boutique_nom}</td>}
                  <td>
                    {a.sous_seuil
                      ? <Badge ton="ouvert">À réapprovisionner</Badge>
                      : <Badge ton="succes">OK</Badge>}
                  </td>
                  <td className="table__actions">
                    <div className="actions-ligne">
                      <Bouton taille="petit" onClick={() => setModale(a)}>Modifier</Bouton>
                      <Bouton variante="fantome" taille="petit" onClick={() => supprimer(a)}>Retirer</Bouton>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {modale && (
        <ModaleArticle
          article={modale.id ? modale : null}
          boutiqueParDefaut={filtres.boutique_id ? Number(filtres.boutique_id) : null}
          onFermer={() => setModale(null)}
          onEnregistre={async () => { setModale(null); await charger(); }}
        />
      )}
    </div>
  );
}
