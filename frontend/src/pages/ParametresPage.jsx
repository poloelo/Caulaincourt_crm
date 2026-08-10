import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { Alerte, Badge, Bouton, Carte, Champ, Chargement, Modale, Vide } from '../components/ui.jsx';

function ModaleUtilisateur({ boutiques, onFermer, onCree }) {
  const [form, setForm] = useState({
    nom: '', email: '', mot_de_passe: '', role: 'vendeur', boutique_id: boutiques[0]?.id ?? '',
  });
  const [erreur, setErreur] = useState(null);
  const [envoi, setEnvoi] = useState(false);
  const maj = (champ) => (e) => setForm({ ...form, [champ]: e.target.value });

  const soumettre = async (e) => {
    e.preventDefault();
    setEnvoi(true);
    setErreur(null);
    try {
      await api.creerUtilisateur({
        ...form,
        boutique_id: form.role === 'admin' ? null : Number(form.boutique_id),
      });
      onCree();
    } catch (err) {
      setErreur(err.message);
      setEnvoi(false);
    }
  };

  return (
    <Modale titre="Nouvel utilisateur" onFermer={onFermer}>
      <form onSubmit={soumettre}>
        <Alerte>{erreur}</Alerte>
        <div className="grille-form">
          <Champ label="Nom *"><input value={form.nom} onChange={maj('nom')} required /></Champ>
          <Champ label="Email *"><input type="email" value={form.email} onChange={maj('email')} required /></Champ>
          <Champ label="Rôle">
            <select value={form.role} onChange={maj('role')}>
              <option value="vendeur">Vendeur</option>
              <option value="admin">Administrateur</option>
            </select>
          </Champ>
          {form.role === 'vendeur' && (
            <Champ label="Boutique *">
              <select value={form.boutique_id} onChange={maj('boutique_id')} required>
                {boutiques.map((b) => <option key={b.id} value={b.id}>{b.nom}</option>)}
              </select>
            </Champ>
          )}
          <Champ label="Mot de passe *" aide="8 caractères minimum.">
            <input type="password" value={form.mot_de_passe} onChange={maj('mot_de_passe')} required minLength={8} />
          </Champ>
        </div>
        <div className="modale__actions">
          <Bouton onClick={onFermer}>Annuler</Bouton>
          <Bouton variante="primaire" type="submit" disabled={envoi}>Créer</Bouton>
        </div>
      </form>
    </Modale>
  );
}

function ModaleBoutique({ onFermer, onCree }) {
  const [form, setForm] = useState({ nom: '', adresse: '', ville: '' });
  const [erreur, setErreur] = useState(null);
  const maj = (champ) => (e) => setForm({ ...form, [champ]: e.target.value });

  const soumettre = async (e) => {
    e.preventDefault();
    setErreur(null);
    try {
      await api.creerBoutique(form);
      onCree();
    } catch (err) {
      setErreur(err.message);
    }
  };

  return (
    <Modale titre="Nouvelle boutique" onFermer={onFermer}>
      <form onSubmit={soumettre}>
        <Alerte>{erreur}</Alerte>
        <div className="grille-form">
          <Champ label="Nom *"><input value={form.nom} onChange={maj('nom')} required /></Champ>
          <Champ label="Ville"><input value={form.ville} onChange={maj('ville')} /></Champ>
        </div>
        <Champ label="Adresse"><input value={form.adresse} onChange={maj('adresse')} /></Champ>
        <div className="modale__actions">
          <Bouton onClick={onFermer}>Annuler</Bouton>
          <Bouton variante="primaire" type="submit">Créer</Bouton>
        </div>
      </form>
    </Modale>
  );
}

export default function ParametresPage() {
  const [etat, setEtat] = useState(null);
  const [erreur, setErreur] = useState(null);
  const [message, setMessage] = useState(null);
  const [delai, setDelai] = useState('');
  const [modale, setModale] = useState(null);

  const charger = useCallback(async () => {
    try {
      const [boutiques, utilisateurs, regles] = await Promise.all([
        api.boutiques(), api.utilisateurs(), api.reglesRelance(),
      ]);
      const globale = regles.regles.find((r) => r.scope_type === 'global');
      setEtat({ boutiques: boutiques.boutiques, utilisateurs: utilisateurs.utilisateurs, regleGlobale: globale });
      setDelai(String(globale?.delai_mois ?? 3));
    } catch (e) {
      setErreur(e.message);
    }
  }, []);

  useEffect(() => { charger(); }, [charger]);

  const enregistrerDelai = async (e) => {
    e.preventDefault();
    setErreur(null);
    try {
      await api.majRegleGlobale(Number(delai));
      setMessage(`Délai de relance mis à jour : ${delai} mois. Les rappels déjà ouverts conservent leur échéance.`);
      await charger();
    } catch (err) {
      setErreur(err.message);
    }
  };

  const basculerUtilisateur = async (u) => {
    setErreur(null);
    try {
      await api.majUtilisateur(u.id, { actif: !u.actif });
      await charger();
    } catch (e) {
      setErreur(e.message);
    }
  };

  if (erreur && !etat) return <Alerte>{erreur}</Alerte>;
  if (!etat) return <Chargement />;

  return (
    <div className="page">
      <div className="page__entete">
        <div>
          <h1>Paramètres</h1>
          <p className="page__sous-titre">Règle de relance, boutiques et accès</p>
        </div>
      </div>

      <Alerte onFermer={() => setErreur(null)}>{erreur}</Alerte>
      <Alerte ton="succes" onFermer={() => setMessage(null)}>{message}</Alerte>

      <Carte titre="Règle de relance">
        <p className="carte__intro">
          Délai appliqué entre la date d’achat d’une paire et le rappel de soin
          généré automatiquement. Une modification ne redate pas les rappels déjà
          ouverts : elle s’applique aux paires enregistrées ensuite.
        </p>
        <form className="form-inline" onSubmit={enregistrerDelai}>
          <Champ label="Délai avant rappel de soin (mois)">
            <input type="number" min="1" max="120" value={delai} onChange={(e) => setDelai(e.target.value)} required />
          </Champ>
          <Bouton variante="primaire" type="submit">Enregistrer</Bouton>
        </form>
      </Carte>

      <Carte
        titre={`Boutiques (${etat.boutiques.length})`}
        action={<Bouton taille="petit" onClick={() => setModale('boutique')}>+ Boutique</Bouton>}
      >
        <div className="table-conteneur">
          <table className="table">
            <thead>
              <tr><th>Nom</th><th>Ville</th><th>Adresse</th><th>Clients</th><th>Rappels ouverts</th><th>Statut</th></tr>
            </thead>
            <tbody>
              {etat.boutiques.map((b) => (
                <tr key={b.id}>
                  <td>{b.nom}</td>
                  <td>{b.ville ?? '—'}</td>
                  <td className="cellule__secondaire">{b.adresse ?? '—'}</td>
                  <td>{b.nb_clients}</td>
                  <td>{b.nb_rappels_ouverts}</td>
                  <td><Badge ton={b.actif ? 'succes' : 'neutre'}>{b.actif ? 'Active' : 'Inactive'}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Carte>

      <Carte
        titre={`Utilisateurs (${etat.utilisateurs.length})`}
        action={<Bouton taille="petit" onClick={() => setModale('utilisateur')}>+ Utilisateur</Bouton>}
      >
        {etat.utilisateurs.length === 0 ? <Vide titre="Aucun utilisateur" /> : (
          <div className="table-conteneur">
            <table className="table">
              <thead>
                <tr><th>Nom</th><th>Email</th><th>Rôle</th><th>Boutique</th><th>Statut</th><th className="table__actions">Actions</th></tr>
              </thead>
              <tbody>
                {etat.utilisateurs.map((u) => (
                  <tr key={u.id}>
                    <td>{u.nom}</td>
                    <td className="cellule__secondaire">{u.email}</td>
                    <td>{u.role === 'admin' ? 'Administrateur' : 'Vendeur'}</td>
                    <td>{u.boutique_nom ?? '—'}</td>
                    <td><Badge ton={u.actif ? 'succes' : 'neutre'}>{u.actif ? 'Actif' : 'Désactivé'}</Badge></td>
                    <td className="table__actions">
                      <Bouton taille="petit" onClick={() => basculerUtilisateur(u)}>
                        {u.actif ? 'Désactiver' : 'Réactiver'}
                      </Bouton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Carte>

      {modale === 'utilisateur' && (
        <ModaleUtilisateur
          boutiques={etat.boutiques}
          onFermer={() => setModale(null)}
          onCree={async () => { setModale(null); await charger(); }}
        />
      )}
      {modale === 'boutique' && (
        <ModaleBoutique
          onFermer={() => setModale(null)}
          onCree={async () => { setModale(null); await charger(); }}
        />
      )}
    </div>
  );
}
