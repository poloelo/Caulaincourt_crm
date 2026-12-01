import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { Alerte, Badge, Bouton, Carte, Chargement, Vide } from '../components/ui.jsx';
import FormulaireClient from '../components/FormulaireClient.jsx';
import FormulaireCommande from '../components/FormulaireCommande.jsx';
import FormulaireSoin from '../components/FormulaireSoin.jsx';
import FormulaireRappel from '../components/FormulaireRappel.jsx';
import { FormulairePaire, FormulaireReception } from '../components/FormulairePaire.jsx';
import {
  LIBELLE_STATUT, TON_TYPE_RAPPEL, dateDuJour, echeanceLisible, formatAnniversaire, formatDate, formatPrix,
  titreRappel,
} from '../lib/format.js';

export default function ClientDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { estAdmin, utilisateur } = useAuth();
  const [donnees, setDonnees] = useState(null);
  const [delais, setDelais] = useState({ soin: 3, fournisseur: 3 });
  const [erreur, setErreur] = useState(null);
  const [message, setMessage] = useState(null);
  // 'commande' | 'edition' | 'rappel' | { soin } | { paire } | { reception }
  const [modale, setModale] = useState(null);

  const charger = useCallback(async () => {
    try {
      setDonnees(await api.client(id));
    } catch (e) {
      setErreur(e.message);
    }
  }, [id]);

  useEffect(() => { charger(); }, [charger]);
  useEffect(() => {
    api.dashboard()
      .then((d) => setDelais({
        soin: d.delai_relance_mois ?? 3,
        fournisseur: d.delai_fournisseur_mois ?? 3,
      }))
      .catch(() => {});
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

  // Droit d'accès / portabilité : le fichier JSON est construit côté API,
  // le navigateur le propose au téléchargement.
  const exporterClient = async () => {
    try {
      const donneesExport = await api.exporterClient(id);
      const blob = new Blob([JSON.stringify(donneesExport, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const lien = document.createElement('a');
      lien.href = url;
      lien.download = `client-${id}-${dateDuJour()}.json`;
      lien.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setErreur(e.message);
    }
  };

  const anonymiserClient = async () => {
    if (!window.confirm(
      'Anonymiser ce client ? Son identité, ses coordonnées, ses notes et ses rappels seront '
      + 'définitivement effacés. Ses achats restent comptés dans les statistiques. Action irréversible.',
    )) return;
    try {
      await api.anonymiserClient(id);
      setMessage('Client anonymisé.');
      await charger();
    } catch (e) {
      setErreur(e.message);
    }
  };

  const traiterRappel = async (rappel, statut) => {
    try {
      const { rappel_suivant: suivant } = await api.majRappel(rappel.id, { statut });
      if (suivant) {
        setMessage(`Rappel traité — le suivant est programmé pour le ${formatDate(suivant.date_echeance)}.`);
      }
      await charger();
    } catch (e) {
      setErreur(e.message);
    }
  };

  // Mêmes règles que l'API : un vendeur ne modifie que ce que sa boutique a
  // vendu (paire) ou réalisé (soin).
  const peutEcrire = (boutiqueId) => estAdmin || boutiqueId === utilisateur.boutique_id;

  const supprimerPaire = async (paire) => {
    const avecSoins = paire.nb_soins > 0 ? ` et ses ${paire.nb_soins} soin(s)` : '';
    if (!window.confirm(`Supprimer la paire « ${paire.modele_libelle} »${avecSoins}, ainsi que ses rappels ?`)) return;
    try {
      await api.supprimerPaire(paire.id);
      setMessage(`Paire « ${paire.modele_libelle} » supprimée.`);
      await charger();
    } catch (e) {
      setErreur(e.message);
    }
  };

  const supprimerSoin = async (soin) => {
    if (!window.confirm(`Supprimer le soin « ${soin.type_soin} » du ${formatDate(soin.date_realisee)} ?`)) return;
    try {
      await api.supprimerSoin(soin.id);
      setMessage('Soin supprimé. Le rappel qu’il avait clôturé reste clôturé : recréez-en un si besoin.');
      await charger();
    } catch (e) {
      setErreur(e.message);
    }
  };

  if (erreur && !donnees) return <Alerte>{erreur}</Alerte>;
  if (!donnees) return <Chargement />;

  const { client, paires, soins, rappels, droits } = donnees;
  const aujourdhui = dateDuJour();
  const rappelsOuverts = rappels.filter((r) => r.statut === 'a_traiter');
  const anonymise = Boolean(client.anonymise_le);

  return (
    <div className="page">
      <div className="page__entete">
        <div>
          <Link to="/clients" className="fil-ariane">← Clients</Link>
          <h1>
            {client.vip === 1 && <span className="etoile-vip" title="Client VIP">⭐</span>}
            {[client.prenom, client.nom].filter(Boolean).join(' ')}
          </h1>
          <p className="page__sous-titre">
            {client.boutique_referente_nom} · client depuis le {formatDate(client.created_at)}
            {client.date_anniversaire && ` · anniversaire le ${formatAnniversaire(client.date_anniversaire)}`}
          </p>
        </div>
        <div className="actions-ligne">
          {droits.modifiable && !anonymise && (
            <>
              <Bouton onClick={() => setModale('edition')}>Modifier</Bouton>
              <Bouton onClick={() => setModale('rappel')}>+ Rappel</Bouton>
            </>
          )}
          {!anonymise && (
            <Bouton variante="primaire" onClick={() => setModale('commande')}>+ Nouvelle commande</Bouton>
          )}
          {droits.modifiable && (
            <Bouton onClick={exporterClient} title="Export RGPD de toutes les données du client">Exporter</Bouton>
          )}
          {estAdmin && !anonymise && <Bouton onClick={anonymiserClient}>Anonymiser</Bouton>}
          {estAdmin && <Bouton variante="danger" onClick={supprimerClient}>Supprimer</Bouton>}
        </div>
      </div>

      <Alerte onFermer={() => setErreur(null)}>{erreur}</Alerte>
      <Alerte ton="succes" onFermer={() => setMessage(null)}>{message}</Alerte>

      {anonymise && (
        <Alerte ton="info">
          Client anonymisé le {formatDate(client.anonymise_le)} : ses achats sont conservés pour les
          statistiques, mais plus aucune donnée personnelle.
        </Alerte>
      )}

      {!droits.modifiable && !anonymise && (
        <Alerte ton="info">
          Ce client est rattaché à {client.boutique_referente_nom} : consultation seule.
          Vous pouvez néanmoins lui enregistrer une commande ou un soin depuis votre boutique.
        </Alerte>
      )}

      <div className="grille grille--sidebar">
        <div className="colonne">
          <Carte
            titre={`Paires (${paires.length})`}
            action={<Bouton taille="petit" onClick={() => setModale('commande')}>+ Commande</Bouton>}
          >
            {paires.length === 0 ? (
              <Vide titre="Aucune paire enregistrée">
                Enregistrez une première commande pour déclencher le suivi.
              </Vide>
            ) : (
              <ul className="liste-paires">
                {paires.map((p) => (
                  <li key={p.id} className="paire">
                    <div className="paire__principal">
                      <h3>
                        {p.modele_libelle}
                        {p.mto === 1 && <Badge ton="fournisseur">MTO</Badge>}
                      </h3>
                      <p className="paire__attributs">
                        {[p.collection, p.forme && `forme ${p.forme}`, p.type_patine, p.matiere,
                          p.pointure && `T. ${p.pointure}`]
                          .filter(Boolean).join(' · ') || '—'}
                      </p>
                      <p className="paire__meta">
                        Achetée le {formatDate(p.date_achat)} · {formatPrix(p.prix)} · {p.boutique_vente_nom}
                        {p.date_reception ? ` · reçue le ${formatDate(p.date_reception)}` : ''}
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
                      {p.mto === 1 && peutEcrire(p.boutique_vente_id) && (
                        <Bouton taille="petit" variante="primaire" onClick={() => setModale({ reception: p })}>
                          Paire reçue
                        </Bouton>
                      )}
                      <Bouton taille="petit" onClick={() => setModale({ soin: p })}>Enregistrer un soin</Bouton>
                      {peutEcrire(p.boutique_vente_id) && (
                        <>
                          <Bouton taille="petit" onClick={() => setModale({ paire: p })}>Modifier</Bouton>
                          <Bouton taille="petit" variante="danger" onClick={() => supprimerPaire(p)}>Supprimer</Bouton>
                        </>
                      )}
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
                    {peutEcrire(s.boutique_id) && (
                      <Bouton taille="petit" variante="fantome" onClick={() => supprimerSoin(s)} aria-label="Supprimer ce soin">
                        Supprimer
                      </Bouton>
                    )}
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
              <div><dt>Anniversaire</dt><dd>{formatAnniversaire(client.date_anniversaire) ?? '—'}</dd></div>
              <div>
                <dt>Statut</dt>
                <dd>{client.vip ? <Badge ton="vip">⭐ VIP</Badge> : 'Client'}</dd>
              </div>
              <div>
                <dt>Sollicitations</dt>
                <dd>
                  {client.consentement_marketing
                    ? `Accepte (depuis le ${formatDate(client.consentement_le)})`
                    : 'Pas de consentement'}
                </dd>
              </div>
              <div><dt>Boutique référente</dt><dd>{client.boutique_referente_nom}</dd></div>
              <div><dt>Paires suivies</dt><dd>{paires.length}</dd></div>
              <div><dt>Rappels ouverts</dt><dd>{rappelsOuverts.length}</dd></div>
            </dl>
            {client.notes && <p className="fiche__notes">{client.notes}</p>}
          </Carte>

          <Carte
            titre={`Rappels (${rappels.length})`}
            action={droits.modifiable
              ? <Bouton taille="petit" onClick={() => setModale('rappel')}>+ Rappel</Bouton>
              : null}
          >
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
                          <span className={`pastille pastille--${TON_TYPE_RAPPEL[r.type] ?? 'libre'}`} />
                          {titreRappel(r)} — {formatDate(r.date_echeance)}
                        </span>
                        <span className="liste-rappels__detail">
                          {r.modele_libelle ?? r.boutique_assignee_nom}
                          {r.recurrence === 'annuelle' ? ' · annuel' : ''}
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

      {modale === 'commande' && (
        <FormulaireCommande
          client={client}
          onFermer={() => setModale(null)}
          onCree={async ({ paires: creees, rappels: nouveaux }) => {
            setModale(null);
            const fournisseurs = nouveaux.filter((r) => r.type === 'fournisseur').length;
            setMessage(
              `Commande enregistrée : ${creees.length} paire${creees.length > 1 ? 's' : ''}, `
              + `${nouveaux.length} rappel${nouveaux.length > 1 ? 's' : ''} créé${nouveaux.length > 1 ? 's' : ''}`
              + `${fournisseurs > 0 ? ` (dont ${fournisseurs} fournisseur pour les paires MTO)` : ''}.`,
            );
            await charger();
          }}
        />
      )}

      {modale === 'edition' && (
        <FormulaireClient
          client={client}
          onFermer={() => setModale(null)}
          onEnregistre={async (reponse) => {
            setModale(null);
            if (reponse.rappels_vip?.length) {
              setMessage(`Client VIP : ${reponse.rappels_vip.length} relance(s) annuelle(s) programmée(s).`);
            } else if (reponse.rappels_vip_annules > 0) {
              setMessage(`Statut VIP retiré : ${reponse.rappels_vip_annules} relance(s) annuelle(s) annulée(s).`);
            }
            await charger();
          }}
        />
      )}

      {modale === 'rappel' && (
        <FormulaireRappel
          client={client}
          paires={paires}
          onFermer={() => setModale(null)}
          onCree={async (rappel) => {
            setModale(null);
            setMessage(`Rappel « ${titreRappel(rappel)} » créé pour le ${formatDate(rappel.date_echeance)}.`);
            await charger();
          }}
        />
      )}

      {modale?.paire && (
        <FormulairePaire
          paire={modale.paire}
          onFermer={() => setModale(null)}
          onEnregistre={async ({ rappels: r }) => {
            setModale(null);
            const details = [
              r?.clos && `rappel ${r.clos.type} clôturé`,
              r?.cree && `rappel ${r.cree.type} créé pour le ${formatDate(r.cree.date_echeance)}`,
              r?.redate && `échéance redatée au ${formatDate(r.redate.date_echeance)}`,
            ].filter(Boolean);
            setMessage(`Paire modifiée${details.length ? ` — ${details.join(', ')}` : ''}.`);
            await charger();
          }}
        />
      )}

      {modale?.reception && (
        <FormulaireReception
          paire={modale.reception}
          delaiSoinMois={delais.soin}
          onFermer={() => setModale(null)}
          onEnregistre={async ({ rappels: r }) => {
            setModale(null);
            setMessage(r?.cree
              ? `Paire réceptionnée — suivi fournisseur clôturé, rappel d’entretien prévu le ${formatDate(r.cree.date_echeance)}.`
              : 'Paire réceptionnée.');
            await charger();
          }}
        />
      )}

      {modale?.soin && (
        <FormulaireSoin
          paire={modale.soin}
          delaiMois={delais.soin}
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
