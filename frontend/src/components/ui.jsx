import { useEffect, useRef } from 'react';

export function Bouton({ variante = 'neutre', taille, children, ...props }) {
  return (
    <button
      type="button"
      className={`btn btn--${variante}${taille ? ` btn--${taille}` : ''}`}
      {...props}
    >
      {children}
    </button>
  );
}

export function Badge({ ton = 'neutre', children }) {
  return <span className={`badge badge--${ton}`}>{children}</span>;
}

export function Carte({ titre, action, children, className = '' }) {
  return (
    <section className={`carte ${className}`}>
      {(titre || action) && (
        <header className="carte__entete">
          {titre && <h2>{titre}</h2>}
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

export function Champ({ label, aide, erreur, children }) {
  return (
    <label className="champ">
      <span className="champ__label">{label}</span>
      {children}
      {aide && !erreur && <span className="champ__aide">{aide}</span>}
      {erreur && <span className="champ__erreur">{erreur}</span>}
    </label>
  );
}

export function Vide({ titre, children }) {
  return (
    <div className="vide">
      <p className="vide__titre">{titre}</p>
      {children && <p className="vide__texte">{children}</p>}
    </div>
  );
}

export function Alerte({ ton = 'erreur', children, onFermer }) {
  if (!children) return null;
  return (
    <div className={`alerte alerte--${ton}`} role={ton === 'erreur' ? 'alert' : 'status'}>
      <span>{children}</span>
      {onFermer && <button type="button" className="alerte__fermer" onClick={onFermer} aria-label="Fermer">×</button>}
    </div>
  );
}

export function Modale({ titre, onFermer, children, large = false }) {
  const refDialogue = useRef(null);

  useEffect(() => {
    const surTouche = (e) => { if (e.key === 'Escape') onFermer(); };
    document.addEventListener('keydown', surTouche);
    refDialogue.current?.querySelector('input, select, textarea, button')?.focus();
    return () => document.removeEventListener('keydown', surTouche);
  }, [onFermer]);

  return (
    <div className="modale__fond" onMouseDown={(e) => { if (e.target === e.currentTarget) onFermer(); }}>
      <div className={`modale${large ? ' modale--large' : ''}`} role="dialog" aria-modal="true" aria-label={titre} ref={refDialogue}>
        <header className="modale__entete">
          <h2>{titre}</h2>
          <button type="button" className="modale__fermer" onClick={onFermer} aria-label="Fermer">×</button>
        </header>
        <div className="modale__corps">{children}</div>
      </div>
    </div>
  );
}

export function Chargement({ texte = 'Chargement…' }) {
  return <div className="chargement" role="status">{texte}</div>;
}
