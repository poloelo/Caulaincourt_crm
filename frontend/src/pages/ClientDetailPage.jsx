import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { Alerte, Badge, Bouton, Carte, Champ, Chargement, Modale, Vide } from '../components/ui.jsx';
import FormulairePaire from '../components/FormulairePaire.jsx';
import FormulaireSoin from '../components/FormulaireSoin.jsx';
import {
  LIBELLE_STATUT, LIBELLE_TYPE_RAPPEL, echeanceLisible, formatDate, formatPrix,
} from '../lib/format.js';

function ModaleEditionClient({ client, onFermer, onEnregistre }) {
  const [form, setForm] = useState({
    nom: client.nom ?? '', prenom: client.prenom ?? '', email: client.email ?? '',
    telephone: client.telephone ?? '', notes: client.notes ?? '',
  });
  const [erreur, setErreur] = useState(null);
  const [envoi, setEnvoi] = useState(false);
  const maj = (champ) => (e) => setForm({ ...form, [champ]: e.target.value });

  const soumettre = async (e) => {
    e.preventDefault();
    setEnvoi(true);
    setErreur(null);
    try {
      await api.majClient(client.id, form);
      onEnregistre();
    } catch (err) {
      setErreur(err.message);
      setEnvoi(false);
    }
  };

  return (
    <Modale titre="Modifier le client" onFermer={onFermer}>
      <form onSubmit={soumettre}>
        <Alerte>{erreur}</Alerte>
        <div className="grille-form">
          <Champ label="Nom *"><input value={form.nom} onChange={maj('nom')} required /></Champ>
          <Champ label="Prénom"><input value={form.prenom} onChange={maj('prenom')} /></Champ>
          <Champ label="Email"><input type="email" value={form.email} onChange={maj('email')} /></Champ>
          <Champ label="Téléphone"><input value={form.telephone} onChange={maj('telephone')} /></Champ>
        </div>
        <Champ label="Notes"><textarea rows="4" value={form.notes} onChange={maj('notes')} /></Champ>
        <div className="modale__actions">
          <Bouton onClick={onFermer}>Annuler</Bouton>
          <Bouton variante="primaire" type="submit" disabled={envoi}>Enregistrer</Bouton>
        </div>
      </form>
    </Modale>
  );
}

export default function ClientDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { estAdmin } = useAuth();
  const [donnees, setDonnees] = useState(null);
  const [delaiMois, setDelaiMois] = useState(3);
  const [erreur, setErreur] = useState(null);
  const [message, setMessage] = useState(null);
  const [modale, setModale] = useState(null); // 'paire' | 'edition' | { soin: paire }

  const charger = useCallback(async () => {
    try {
      setDonnees(await api.client(id));
    } catch (e) {
      setErreur(e.message);
    }
  }, [id]);

  useEffect(() => { charger(); }, [charger]);
  useEffect(() => {
    api.dashboard().then((d) => setDelaiMois(d.delai_relance_mois ?? 3)).catch(() => {});
  }, []);

  const supprimerClient = async () => {
    if (!window.confirm('Supprimer ce client, ses paires, ses soins et ses rappels ?')) return;
    try {
      await api.supprimerClient(id);
      navigate('/clients');
    } catch (e) {
      setErreur(e.message);
    }
  };

  const traiterRappel = async (rappel, statut) => {
    try {
      await api.majRappel(rappel.id, { statut });
      await charger();
    } catch (e) {
      setErreur(e.message);
    }
  };

  if (erreur && !donnees) return <Alerte>{erreur}</Alerte>;
  if (!donnees) return <Chargement />;

  const { client, paires, soins, rappels, droits } = donnees;
  const aujourdhui = new Date().toISOString().slice(0, 10);
  const rappelsOuverts = rappels.filter((r) => r.statut === 'a_traiter');

  return (
    <div className="page">
      <div className="page__entete">
        <div>
          <Link to="/clients" className="fil-ariane">← Clients</Link>
          <h1>{[client.prenom, client.nom].filter(Boolean).join(' ')}</h1>
          <p className="page__sous-titre">
            {client.boutique_referente_nom} · client depuis le {formatDate(client.created_at)}
          </p>
        </div>
        <div className="actions-ligne">
          {droits.modifiable && (
            <>
              <Bouton onClick={() => setModale('edition')}>Modifier</Bouton>
              <Bouton variante="primaire" onClick={() => setModale('paire')}>+ Ajouter une paire</Bouton>
            </>
          )}
          {estAdmin && <Bouton variante="danger" onClick={supprimerClient}>Supprimer</Bouton>}
        </div>
      </div>

      <Alerte onFermer={() => setErreur(null)}>{erreur}</Alerte>
      <Alerte ton="succes" onFermer={() => setMessage(null)}>{message}</Alerte>

      {!droits.modifiable && (
        <Alerte ton="info">
          Ce client est rattaché à {client.boutique_referente_nom} : consultation seule.
          Vous pouvez néanmoins lui vendre une paire ou lui faire un soin depuis votre boutique.
        </Alerte>
      )}

      <div className="grille grille--sidebar">
        <div className="colonne">
          <Carte
            titre={`Paires (${paires.length})`}
            action={<Bouton taille="petit" onClick={() => setModale('paire')}>+ Paire</Bouton>}
          >
            {paires.length === 0 ? (
              <Vide titre="Aucune paire enregistrée">
                Ajoutez la première paire pour déclencher le suivi des soins.
              </Vide>
            ) : (
              <ul className="liste-paires">
                {paires.map((p) => (
                  <li key={p.id} className="paire">
                    <div className="paire__principal">
                      <h3>{p.modele_libelle}</h3>
                      <p className="paire__attributs">
                        {[p.collection, p.type_patine, p.couleur, p.matiere, p.pointure && `T. ${p.pointure}`]
                          .filter(Boolean).join(' · ') || '—'}
                      </p>
                      <p className="paire__meta">
                        Achetée le {formatDate(p.date_achat)} · {formatPrix(p.prix)} · {p.boutique_vente_nom}
                        {p.reference_shopify ? ` · ${p.reference_shopify}` : ''}
                      </p>
                      <p className="paire__meta">
                        {p.nb_soins > 0
                          ? `${p.nb_soins} soin${p.nb_soins > 1 ? 's' : ''} · dernier le ${formatDate(p.dernier_soin)}`
                          : 'Aucun soin enregistré'}
                      </p>
                      {p.notes && <p className="paire__notes">{p.notes}</p>}
                    </div>
                    <div className="paire__actions">
                      <Bouton taille="petit" onClick={() => setModale({ soin: p })}>Enregistrer un soin</Bouton>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Carte>

          <Carte titre={`Historique des soins (${soins.length})`}>
            {soins.length === 0 ? (
              <Vide titre="Aucun soin réalisé" />
            ) : (
              <ul className="chronologie">
                {soins.map((s) => (
                  <li key={s.id}>
                    <div className="chronologie__date">{formatDate(s.date_realisee)}</div>
                    <div>
                      <strong>{s.type_soin}</strong> — {s.modele_libelle}
                      <div className="cellule__secondaire">
                        {s.boutique_nom}{s.utilisateur_nom ? ` · ${s.utilisateur_nom}` : ''}
                      </div>
                      {s.notes && <p className="chronologie__notes">{s.notes}</p>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Carte>
        </div>

        <div className="colonne">
          <Carte titre="Fiche">
            <dl className="fiche">
              <div><dt>Téléphone</dt><dd>{client.telephone ?? '—'}</dd></div>
              <div><dt>Email</dt><dd>{client.email ?? '—'}</dd></div>
              <div><dt>Boutique référente</dt><dd>{client.boutique_referente_nom}</dd></div>
              <div><dt>Paires suivies</dt><dd>{paires.length}</dd></div>
              <div><dt>Rappels ouverts</dt><dd>{rappelsOuverts.length}</dd></div>
            </dl>
            {client.notes && <p className="fiche__notes">{client.notes}</p>}
          </Carte>

          <Carte titre={`Rappels (${rappels.length})`}>
            {rappels.length === 0 ? (
              <Vide titre="Aucun rappel" />
            ) : (
              <ul className="liste-rappels liste-rappels--compacte">
                {rappels.map((r) => {
                  const echeance = echeanceLisible(r.date_echeance, aujourdhui);
                  const ouvert = r.statut === 'a_traiter';
                  return (
                    <li key={r.id} className="liste-rappels__ligne">
                      <div>
                        <span className="liste-rappels__client">
                          {LIBELLE_TYPE_RAPPEL[r.type]} — {formatDate(r.date_echeance)}
                        </span>
                        <span className="liste-rappels__detail">
                          {r.modele_libelle ?? '—'} · {r.boutique_assignee_nom}
                          {r.nb_reports > 0 ? ` · reporté ×${r.nb_reports}` : ''}
                        </span>
                        {ouvert && <span className={`etiquette etiquette--${echeance.niveau}`}>{echeance.texte}</span>}
                      </div>
                      <div className="liste-rappels__actions">
                        <Badge ton={ouvert ? 'ouvert' : r.statut === 'traite' ? 'succes' : 'neutre'}>
                          {LIBELLE_STATUT[r.statut]}
                        </Badge>
                        {ouvert && (
                          <Bouton taille="petit" onClick={() => traiterRappel(r, 'traite')}>Traiter</Bouton>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Carte>
        </div>
      </div>

      {modale === 'paire' && (
        <FormulairePaire
          client={client}
          onFermer={() => setModale(null)}
          onCree={async (paire, rappel) => {
            setModale(null);
            setMessage(`Paire « ${paire.modele_libelle} » ajoutée — rappel de soin créé pour le ${formatDate(rappel.date_echeance)}.`);
            await charger();
          }}
        />
      )}

      {modale === 'edition' && (
        <ModaleEditionClient
          client={client}
          onFermer={() => setModale(null)}
          onEnregistre={async () => { setModale(null); await charger(); }}
        />
      )}

      {modale?.soin && (
        <FormulaireSoin
          paire={modale.soin}
          delaiMois={delaiMois}
          onFermer={() => setModale(null)}
          onEnregistre={async (soin, rappelCloture) => {
            setModale(null);
            setMessage(rappelCloture
              ? `Soin « ${soin.type_soin} » enregistré — le rappel du ${formatDate(rappelCloture.date_echeance)} a été clôturé.`
              : `Soin « ${soin.type_soin} » enregistré.`);
            await charger();
          }}
        />
      )}
    </div>
  );
}
