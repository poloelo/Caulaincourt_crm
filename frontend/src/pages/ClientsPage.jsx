import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useReferentiel } from '../lib/ReferentielContext.jsx';
import { Alerte, Badge, Bouton, Carte, Chargement, Champ, Modale, Vide } from '../components/ui.jsx';
import { formatDate } from '../lib/format.js';

function ModaleNouveauClient({ onFermer, onCree }) {
  const { estAdmin, utilisateur } = useAuth();
  const { boutiques } = useReferentiel();
  const [form, setForm] = useState({
    nom: '', prenom: '', email: '', telephone: '', notes: '',
    boutique_referente_id: estAdmin ? (boutiques[0]?.id ?? '') : utilisateur.boutique_id,
  });
  const [erreur, setErreur] = useState(null);
  const [envoi, setEnvoi] = useState(false);

  const soumettre = async (e) => {
    e.preventDefault();
    setEnvoi(true);
    setErreur(null);
    try {
      const { client } = await api.creerClient({
        ...form,
        boutique_referente_id: estAdmin ? Number(form.boutique_referente_id) : undefined,
      });
      onCree(client);
    } catch (err) {
      setErreur(err.message);
      setEnvoi(false);
    }
  };

  const maj = (champ) => (e) => setForm({ ...form, [champ]: e.target.value });

  return (
    <Modale titre="Nouveau client" onFermer={onFermer}>
      <form onSubmit={soumettre}>
        <Alerte>{erreur}</Alerte>
        <div className="grille-form">
          <Champ label="Nom *"><input value={form.nom} onChange={maj('nom')} required /></Champ>
          <Champ label="Prénom"><input value={form.prenom} onChange={maj('prenom')} /></Champ>
          <Champ label="Email"><input type="email" value={form.email} onChange={maj('email')} /></Champ>
          <Champ label="Téléphone"><input value={form.telephone} onChange={maj('telephone')} /></Champ>
          {estAdmin && (
            <Champ label="Boutique référente">
              <select value={form.boutique_referente_id} onChange={maj('boutique_referente_id')}>
                {boutiques.map((b) => <option key={b.id} value={b.id}>{b.nom}</option>)}
              </select>
            </Champ>
          )}
        </div>
        <Champ label="Notes">
          <textarea rows="3" value={form.notes} onChange={maj('notes')} />
        </Champ>
        <div className="modale__actions">
          <Bouton onClick={onFermer}>Annuler</Bouton>
          <Bouton variante="primaire" type="submit" disabled={envoi}>
            {envoi ? 'Création…' : 'Créer le client'}
          </Bouton>
        </div>
      </form>
    </Modale>
  );
}

export default function ClientsPage() {
  const { estAdmin } = useAuth();
  const { boutiques } = useReferentiel();
  const navigate = useNavigate();
  const [recherche, setRecherche] = useState('');
  const [portee, setPortee] = useState('ma_boutique');
  const [boutiqueId, setBoutiqueId] = useState('');
  const [donnees, setDonnees] = useState(null);
  const [erreur, setErreur] = useState(null);
  const [nouveau, setNouveau] = useState(false);

  const charger = useCallback(async (q) => {
    try {
      const params = { q, portee };
      if (estAdmin && boutiqueId) params.boutique_id = boutiqueId;
      setDonnees(await api.clients(params));
    } catch (e) {
      setErreur(e.message);
    }
  }, [portee, boutiqueId, estAdmin]);

  // Debounce : la recherche part 300 ms après la dernière frappe.
  useEffect(() => {
    const t = setTimeout(() => charger(recherche), 300);
    return () => clearTimeout(t);
  }, [recherche, charger]);

  return (
    <div className="page">
      <div className="page__entete">
        <div>
          <h1>Clients</h1>
          <p className="page__sous-titre">
            {donnees ? `${donnees.total} client${donnees.total > 1 ? 's' : ''}` : '…'}
            {portee === 'toutes' && !estAdmin ? ' · recherche toutes boutiques' : ''}
          </p>
        </div>
        <Bouton variante="primaire" onClick={() => setNouveau(true)}>+ Nouveau client</Bouton>
      </div>

      <Carte className="carte--filtres">
        <div className="filtres">
          <label className="filtre filtre--large">
            <span>Rechercher</span>
            <input
              type="search"
              placeholder="Nom, prénom, email ou téléphone…"
              value={recherche}
              onChange={(e) => setRecherche(e.target.value)}
            />
          </label>

          {estAdmin ? (
            <label className="filtre">
              <span>Boutique</span>
              <select value={boutiqueId} onChange={(e) => setBoutiqueId(e.target.value)}>
                <option value="">Toutes</option>
                {boutiques.map((b) => <option key={b.id} value={b.id}>{b.nom}</option>)}
              </select>
            </label>
          ) : (
            <label className="filtre">
              <span>Périmètre</span>
              <select value={portee} onChange={(e) => setPortee(e.target.value)}>
                <option value="ma_boutique">Ma boutique</option>
                <option value="toutes">Toutes les boutiques</option>
              </select>
            </label>
          )}
        </div>
      </Carte>

      <Alerte onFermer={() => setErreur(null)}>{erreur}</Alerte>

      {!donnees ? <Chargement /> : donnees.clients.length === 0 ? (
        <Vide titre="Aucun client trouvé">
          {portee === 'ma_boutique' && !estAdmin
            ? 'Essayez d’élargir le périmètre à toutes les boutiques.'
            : 'Ajustez votre recherche ou créez un nouveau client.'}
        </Vide>
      ) : (
        <div className="table-conteneur">
          <table className="table">
            <thead>
              <tr>
                <th>Client</th>
                <th>Contact</th>
                <th>Boutique référente</th>
                <th>Paires</th>
                <th>Rappels ouverts</th>
                <th>Depuis</th>
              </tr>
            </thead>
            <tbody>
              {donnees.clients.map((c) => (
                <tr key={c.id} className="ligne--cliquable" onClick={() => navigate(`/clients/${c.id}`)}>
                  <td>
                    <Link to={`/clients/${c.id}`} className="lien-table" onClick={(e) => e.stopPropagation()}>
                      {[c.prenom, c.nom].filter(Boolean).join(' ')}
                    </Link>
                  </td>
                  <td>
                    {c.telephone ?? '—'}
                    <div className="cellule__secondaire">{c.email ?? '—'}</div>
                  </td>
                  <td>{c.boutique_referente_nom}</td>
                  <td>{c.nb_paires}</td>
                  <td>
                    {c.nb_rappels_ouverts > 0
                      ? <Badge ton="ouvert">{c.nb_rappels_ouverts}</Badge>
                      : <span className="cellule__secondaire">0</span>}
                  </td>
                  <td>{formatDate(c.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {nouveau && (
        <ModaleNouveauClient
          onFermer={() => setNouveau(false)}
          onCree={(client) => navigate(`/clients/${client.id}`)}
        />
      )}
    </div>
  );
}
