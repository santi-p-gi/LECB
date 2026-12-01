// Traducción: el panel de "Traducir" / "Ver original" y el aviso para descargar el traductor.
import { useEffect, useState } from 'react';
import { BYTES_DESCARGA, descargarTraductor, traducir, traductorDescargado } from '../traductor';
import { enMB } from '../almacenamiento';
import { contarEvento } from '../estadisticas';
import { Cerrar } from './Iconos';

// Si el traductor ya está descargado, y cómo va la descarga.
export function useTraductor() {
  const [descargado, setDescargado] = useState<boolean | null>(null);
  const [progreso, setProgreso] = useState<number | null>(null);
  const [error, setError] = useState(false);
  // Varias partes usan el traductor (el panel, el interruptor de Aa): si una lo descarga, avisa a las demás.
  useEffect(() => {
    const revisar = () => traductorDescargado().then(setDescargado);
    revisar();
    window.addEventListener('lecb-traductor', revisar);
    return () => window.removeEventListener('lecb-traductor', revisar);
  }, []);
  async function descargar() {
    setError(false);
    setProgreso(0);
    try {
      await descargarTraductor(setProgreso);
      contarEvento('traductor-descargado');
      setDescargado(true);
      window.dispatchEvent(new Event('lecb-traductor'));
    } catch (err) {
      console.error(err);
      setError(true);
    } finally {
      setProgreso(null);
    }
  }
  return { descargado, progreso, error, descargar };
}

export function AvisoDescarga({ traductor }: { traductor: ReturnType<typeof useTraductor> }) {
  const { progreso, error, descargar } = traductor;
  return (
    <div className="aviso-traductor">
      <p>
        Para traducir sin que tu libro salga de tu dispositivo, LECB usa un traductor que funciona dentro del
        navegador. Hay que descargarlo <b>una sola vez</b> ({enMB(BYTES_DESCARGA)}); después anda incluso sin
        internet. Si estás con datos móviles, quizás prefieras hacerlo con Wi‑Fi.
      </p>
      {progreso !== null ? (
        <div className="descarga-traductor" role="progressbar" aria-valuenow={Math.round(progreso * 100)} aria-valuemin={0} aria-valuemax={100}>
          <span style={{ width: `${progreso * 100}%` }} />
          <small>Descargando el traductor… {Math.round(progreso * 100)} %</small>
        </div>
      ) : (
        <button className="boton-traductor" onClick={descargar}>Descargar el traductor</button>
      )}
      {error && <p className="error-traductor">No se pudo descargar. Revisá tu conexión y probá de nuevo.</p>}
    </div>
  );
}

// Panel de abajo (como el del diccionario). "traducir": muestra el texto en español.
// "original": con el libro en español, muestra cómo era en inglés.
export function PanelTraduccion({ texto, modo, onCerrar }: { texto: string; modo: 'traducir' | 'original'; onCerrar: () => void }) {
  const traductor = useTraductor();
  const [resultado, setResultado] = useState<{ tipo: 'traduciendo' } | { tipo: 'listo'; texto: string } | { tipo: 'error' }>({ tipo: 'traduciendo' });

  useEffect(() => {
    if (modo !== 'traducir' || !traductor.descargado) return;
    let vigente = true;
    setResultado({ tipo: 'traduciendo' });
    traducir(texto)
      .then((t) => vigente && setResultado({ tipo: 'listo', texto: t }))
      .catch((err) => {
        console.error(err);
        if (vigente) setResultado({ tipo: 'error' });
      });
    return () => {
      vigente = false;
    };
  }, [texto, modo, traductor.descargado]);

  useEffect(() => {
    const f = (e: KeyboardEvent) => e.key === 'Escape' && onCerrar();
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, [onCerrar]);

  return (
    <>
      <div className="diccionario-fondo" onClick={onCerrar} />
      <aside className="diccionario traduccion" role="dialog" aria-label={modo === 'traducir' ? 'Traducción' : 'Texto original'}>
        <div className="diccionario-cab">
          <div>
            <h2>{modo === 'traducir' ? 'Traducción' : 'Original en inglés'}</h2>
            {modo === 'traducir' && <p className="diccionario-forma traduccion-origen">«{texto}»</p>}
          </div>
          <button className="btn-l" onClick={onCerrar} aria-label="Cerrar">
            <Cerrar />
          </button>
        </div>
        <div className="diccionario-cuerpo">
          {modo === 'original' ? (
            <p className="traduccion-texto" lang="en">{texto}</p>
          ) : traductor.descargado === false ? (
            <AvisoDescarga traductor={traductor} />
          ) : resultado.tipo === 'listo' ? (
            <p className="traduccion-texto" lang="es">{resultado.texto}</p>
          ) : resultado.tipo === 'error' ? (
            <p className="diccionario-aviso">No se pudo traducir. Probá de nuevo en un rato.</p>
          ) : (
            <p className="diccionario-aviso">Traduciendo…</p>
          )}
        </div>
        <div className="diccionario-pie">
          <span>Traducción automática hecha en tu dispositivo (traductor de Firefox)</span>
        </div>
      </aside>
    </>
  );
}

// "Leer en español" en el panel Aa. Si el traductor no está, primero ofrece descargarlo.
export function ControlTraduccion({ activa, onCambiar, nota }: { activa: boolean; onCambiar: (activa: boolean) => void; nota?: string }) {
  const traductor = useTraductor();
  const [pidiendo, setPidiendo] = useState(false);
  // Apenas termina la descarga pedida, se activa.
  useEffect(() => {
    if (pidiendo && traductor.descargado) {
      setPidiendo(false);
      onCambiar(true);
    }
  }, [pidiendo, traductor.descargado, onCambiar]);
  return (
    <div className="grupo">
      <p className="grupo-tit">Idioma</p>
      <label className="interruptor">
        Leer en español
        <input
          type="checkbox"
          checked={activa || pidiendo}
          disabled={traductor.descargado === null}
          onChange={(e) => {
            if (!e.target.checked) {
              setPidiendo(false);
              onCambiar(false);
            } else if (traductor.descargado) onCambiar(true);
            else setPidiendo(true);
          }}
        />
      </label>
      <p className="nota-op">
        {activa
          ? 'Traducción automática, hecha en tu dispositivo. Para ver cómo era una frase en inglés, seleccionala y tocá «Ver original».'
          : nota ?? 'El libro está en inglés: LECB lo puede traducir mientras leés, sin que salga de tu dispositivo.'}
      </p>
      {pidiendo && !traductor.descargado && <AvisoDescarga traductor={traductor} />}
    </div>
  );
}
