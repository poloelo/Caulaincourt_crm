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
          <Champ label="Mot de passe provisoire *" aide="10 caractères, une lettre et un chiffre. À changer à la première connexion.">
            <input type="password" value={form.mot_de_passe} onChange={maj('mot_de_passe')} required minLength={10} />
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

function ModaleReinitialisation({ utilisateur, onFermer, onFait }) {
  const [motDePasse, setMotDePasse] = useState('');
  const [erreur, setErreur] = useState(null);
  const [envoi, setEnvoi] = useState(false);

  const soumettre = async (e) => {
    e.preventDefault();
    setEnvoi(true);
    setErreur(null);
    try {
      await api.majUtilisateur(utilisateur.id, { mot_de_passe: motDePasse });
      onFait();
    } catch (err) {
      setErreur(err.message);
      setEnvoi(false);
    }
  };

  return (
    <Modale titre={`Réinitialiser le mot de passe — ${utilisateur.nom}`} onFermer={onFermer}>
      <form onSubmit={soumettre}>
        <Alerte>{erreur}</Alerte>
        <p className="modale__intro">
          Communiquez ce mot de passe provisoire à {utilisateur.nom} : il lui sera demandé
          d’en choisir un nouveau à sa prochaine action dans le CRM.
        </p>
        <Champ label="Mot de passe provisoire *" aide="10 caractères, une lettre et un chiffre.">
          <input type="text" value={motDePasse} onChange={(e) => setMotDePasse(e.target.value)} required minLength={10} autoComplete="off" />
        </Champ>
        <div className="modale__actions">
          <Bouton onClick={onFermer}>Annuler</Bouton>
          <Bouton variante="primaire" type="submit" disabled={envoi}>Réinitialiser</Bouton>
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
  const [delais, setDelais] = useState({ soin: '', fournisseur: '' });
  const [dates, setDates] = useState({ collection_hiver_jour: '', collection_ete_jour: '' });
  const [modale, setModale] = useState(null);

  const charger = useCallback(async () => {
    try {
      const [boutiques, utilisateurs, regles, parametres] = await Promise.all([
        api.boutiques(), api.utilisateurs(), api.reglesRelance(), api.parametres(),
      ]);
      const globales = Object.fromEntries(
        regles.regles.filter((r) => r.scope_type === 'global').map((r) => [r.domaine, r.delai_mois]),
      );
      setEtat({ boutiques: boutiques.boutiques, utilisateurs: utilisateurs.utilisateurs });
      setDelais({
        soin: String(globales.soin ?? 3),
        fournisseur: String(globales.fournisseur ?? 3),
      });
      setDates({
        collection_hiver_jour: parametres.parametres.collection_hiver_jour ?? '09-01',
        collection_ete_jour: parametres.parametres.collection_ete_jour ?? '03-01',
      });
    } catch (e) {
      setErreur(e.message);
    }
  }, []);

  useEffect(() => { charger(); }, [charger]);

  const enregistrerDelais = async (e) => {
    e.preventDefault();
    setErreur(null);
    try {
      await api.majRegleGlobale(Number(delais.soin), 'soin');
      await api.majRegleGlobale(Number(delais.fournisseur), 'fournisseur');
      setMessage(
        `Délais mis à jour : soin ${delais.soin} mois, fournisseur ${delais.fournisseur} mois. `
        + 'Les rappels déjà ouverts conservent leur échéance.',
      );
      await charger();
    } catch (err) {
      setErreur(err.message);
    }
  };

  // Les dates de collection sont saisies en JJ/MM et stockées en MM-JJ.
  const enregistrerDates = async (e) => {
    e.preventDefault();
    setErreur(null);
    try {
      await api.majParametres(dates);
      setMessage('Dates des relances de collection mises à jour. Les rappels déjà ouverts gardent leur échéance ; la nouvelle date s’appliquera à la reconduction suivante.');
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

      <Carte titre="Règles de relance">
        <p className="carte__intro">
          Délais appliqués entre la date d’achat d’une paire et le rappel généré
          automatiquement : entretien pour une paire en stock, suivi fournisseur
          pour une paire MTO. Une modification ne redate pas les rappels déjà
          ouverts : elle s’applique aux paires enregistrées ensuite.
        </p>
        <form className="form-inline" onSubmit={enregistrerDelais}>
          <Champ label="Délai avant rappel de soin (mois)">
            <input
              type="number" min="1" max="120" required
              value={delais.soin}
              onChange={(e) => setDelais({ ...delais, soin: e.target.value })}
            />
          </Champ>
          <Champ label="Délai avant rappel fournisseur (mois)">
            <input
              type="number" min="1" max="120" required
              value={delais.fournisseur}
              onChange={(e) => setDelais({ ...delais, fournisseur: e.target.value })}
            />
          </Champ>
          <Bouton variante="primaire" type="submit">Enregistrer</Bouton>
        </form>
      </Carte>

      <Carte titre="Relances des clients VIP">
        <p className="carte__intro">
          Dates auxquelles tombent chaque année les relances de collection des
          clients VIP. La relance d’anniversaire, elle, suit la date de naissance
          de chaque client. Ces dates s’appliquent aux rappels créés ensuite ;
          les rappels ouverts gardent leur échéance.
        </p>
        <form className="form-inline" onSubmit={enregistrerDates}>
          <Champ label="Collection hiver (MM-JJ)">
            <input
              pattern="\d{2}-\d{2}" placeholder="09-01" required
              value={dates.collection_hiver_jour}
              onChange={(e) => setDates({ ...dates, collection_hiver_jour: e.target.value })}
            />
          </Champ>
          <Champ label="Collection été (MM-JJ)">
            <input
              pattern="\d{2}-\d{2}" placeholder="03-01" required
              value={dates.collection_ete_jour}
              onChange={(e) => setDates({ ...dates, collection_ete_jour: e.target.value })}
            />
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
                    <td>
                      <Badge ton={u.actif ? 'succes' : 'neutre'}>{u.actif ? 'Actif' : 'Désactivé'}</Badge>
                      {u.actif === 1 && u.doit_changer_mdp === 1 && <> <Badge ton="ouvert">Mot de passe provisoire</Badge></>}
                    </td>
                    <td className="table__actions">
                      <Bouton taille="petit" onClick={() => setModale({ reinitialiser: u })}>Mot de passe</Bouton>{' '}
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
      {modale?.reinitialiser && (
        <ModaleReinitialisation
          utilisateur={modale.reinitialiser}
          onFermer={() => setModale(null)}
          onFait={async () => {
            setModale(null);
            setMessage(`Mot de passe de ${modale.reinitialiser.nom} réinitialisé.`);
            await charger();
          }}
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
