import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useReferentiel } from '../lib/ReferentielContext.jsx';
import { Alerte, Badge, Bouton, Carte, Chargement, Vide } from '../components/ui.jsx';
import FormulaireClient from '../components/FormulaireClient.jsx';
import { formatAnniversaire, formatDate } from '../lib/format.js';

export default function ClientsPage() {
  const { estAdmin } = useAuth();
  const { boutiques, collections } = useReferentiel();
  const navigate = useNavigate();
  const [filtres, setFiltres] = useState({
    q: '', portee: 'ma_boutique', boutique_id: '', vip: '', modele: '', forme: '',
  });
  const [donnees, setDonnees] = useState(null);
  const [erreur, setErreur] = useState(null);
  const [nouveau, setNouveau] = useState(false);

  // Toutes les formes du catalogue, dédoublonnées : une même forme (Bonaparte,
  // Diplomate…) est partagée par plusieurs collections.
  const formes = useMemo(() => {
    const ensemble = new Set();
    for (const c of collections) for (const f of c.formes ?? []) ensemble.add(f);
    return [...ensemble].sort((a, b) => a.localeCompare(b, 'fr'));
  }, [collections]);

  const charger = useCallback(async (courants) => {
    try {
      const params = {
        q: courants.q,
        portee: courants.portee,
        vip: courants.vip,
        modele: courants.modele,
        forme: courants.forme,
      };
      if (estAdmin && courants.boutique_id) params.boutique_id = courants.boutique_id;
      setDonnees(await api.clients(params));
    } catch (e) {
      setErreur(e.message);
    }
  }, [estAdmin]);

  // Debounce : la recherche part 300 ms après la dernière frappe.
  useEffect(() => {
    const t = setTimeout(() => charger(filtres), 300);
    return () => clearTimeout(t);
  }, [filtres, charger]);

  const maj = (champ) => (e) => setFiltres({ ...filtres, [champ]: e.target.value });
  const filtreActif = filtres.vip !== '' || filtres.modele !== '' || filtres.forme !== '';

  return (
    <div className="page">
      <div className="page__entete">
        <div>
          <h1>Clients</h1>
          <p className="page__sous-titre">
            {donnees ? `${donnees.total} client${donnees.total > 1 ? 's' : ''}` : '…'}
            {filtres.portee === 'toutes' && !estAdmin ? ' · recherche toutes boutiques' : ''}
            {filtreActif ? ' · filtres actifs' : ''}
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
              value={filtres.q}
              onChange={maj('q')}
            />
          </label>

          <label className="filtre">
            <span>Statut</span>
            <select value={filtres.vip} onChange={maj('vip')}>
              <option value="">Tous</option>
              <option value="true">⭐ VIP uniquement</option>
              <option value="false">Non VIP</option>
            </select>
          </label>

          <label className="filtre">
            <span>Modèle acheté</span>
            <input
              type="search"
              placeholder="Boston, Bandit…"
              value={filtres.modele}
              onChange={maj('modele')}
            />
          </label>

          <label className="filtre">
            <span>Forme</span>
            <select value={filtres.forme} onChange={maj('forme')}>
              <option value="">Toutes</option>
              {formes.map((f) => <option key={f} value={f}>{f}</option>)}
            </select>
          </label>

          {estAdmin ? (
            <label className="filtre">
              <span>Boutique</span>
              <select value={filtres.boutique_id} onChange={maj('boutique_id')}>
                <option value="">Toutes</option>
                {boutiques.map((b) => <option key={b.id} value={b.id}>{b.nom}</option>)}
              </select>
            </label>
          ) : (
            <label className="filtre">
              <span>Périmètre</span>
              <select value={filtres.portee} onChange={maj('portee')}>
                <option value="ma_boutique">Ma boutique</option>
                <option value="toutes">Toutes les boutiques</option>
              </select>
            </label>
          )}

          {filtreActif && (
            <Bouton
              taille="petit"
              onClick={() => setFiltres({ ...filtres, vip: '', modele: '', forme: '' })}
            >
              Effacer les filtres
            </Bouton>
          )}
        </div>
      </Carte>

      <Alerte onFermer={() => setErreur(null)}>{erreur}</Alerte>

      {!donnees ? <Chargement /> : donnees.clients.length === 0 ? (
        <Vide titre="Aucun client trouvé">
          {filtres.portee === 'ma_boutique' && !estAdmin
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
                <th>Anniversaire</th>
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
                    {c.vip === 1 && <span className="etoile-vip" title="Client VIP">⭐</span>}
                    <Link to={`/clients/${c.id}`} className="lien-table" onClick={(e) => e.stopPropagation()}>
                      {[c.prenom, c.nom].filter(Boolean).join(' ')}
                    </Link>
                  </td>
                  <td>
                    {c.telephone ?? '—'}
                    <div className="cellule__secondaire">{c.email ?? '—'}</div>
                  </td>
                  <td className="cellule__secondaire">{formatAnniversaire(c.date_anniversaire) ?? '—'}</td>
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
        <FormulaireClient
          onFermer={() => setNouveau(false)}
          onEnregistre={({ client }) => navigate(`/clients/${client.id}`)}
        />
      )}
    </div>
  );
}
