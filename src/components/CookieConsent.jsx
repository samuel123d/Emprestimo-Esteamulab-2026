export default function CookieConsent({
  analyticsConsent,
  ready,
  settingsOpen,
  saving,
  onSave,
  onClose,
}) {
  if (!ready || (analyticsConsent !== null && !settingsOpen)) return null

  return (
    <aside className="cookie-consent" role="dialog" aria-labelledby="cookie-consent-title" aria-describedby="cookie-consent-description">
      <div className="cookie-consent-copy">
        <h2 id="cookie-consent-title">Privacidade e cookies</h2>
        <p id="cookie-consent-description">
          Usamos armazenamento essencial para login e funcionamento. A análise opcional de navegação só é ativada se você permitir.
        </p>
        <details className="cookie-consent-policy">
          <summary>Política de privacidade</summary>
          <div>
            <h3>Dados tratados</h3>
            <p>O ESTEAMULAB pode registrar nome, e-mail, celular e foto de perfil; empréstimos e devoluções de produtos e livros; solicitações de oficinas; notificações; preferência de cookies opcionais; presença recente; e advertências ou restrições administrativas, quando aplicáveis.</p>
            <h3>Finalidade e acesso</h3>
            <p>Usamos esses dados para autenticar contas, administrar reservas, acompanhar empréstimos, organizar oficinas, enviar avisos, proteger o serviço e analisar a utilização dos acervos. Administradores autorizados acessam os dados necessários à operação. As análises não são usadas para publicidade.</p>
            <h3>Cookies, serviços e retenção</h3>
            <p>O login e as preferências essenciais podem ser mantidos pelo navegador e pelos serviços de autenticação. A análise opcional do Vercel fica desativada até sua autorização; recusá-la não impede as funções principais. Os dados operacionais são processados pelos serviços Firebase/Google. O histórico não tem exclusão automática e é mantido enquanto necessário à operação e à prestação de contas.</p>
            <h3>Seus direitos e contato</h3>
            <p>Você pode corrigir seus dados em Meu perfil e solicitar informações, correção ou exclusão quando cabível, conforme a LGPD. Pedidos podem exigir análise para preservar registros operacionais. Para dúvidas, contate a equipe pelo <a href="https://www.instagram.com/esteamulab/" target="_blank" rel="noopener noreferrer">Instagram oficial do ESTEAMULAB</a>.</p>
          </div>
        </details>
      </div>
      <div className="cookie-consent-actions">
        <button className="btn btn-outline-secondary" type="button" onClick={() => onSave(false)} disabled={saving}>
          Recusar opcionais
        </button>
        <button className="btn btn-primary" type="button" onClick={() => onSave(true)} disabled={saving}>
          {saving ? 'Salvando...' : 'Aceitar cookies opcionais'}
        </button>
        {settingsOpen && analyticsConsent !== null && (
          <button className="btn btn-link" type="button" onClick={onClose} disabled={saving}>
            Fechar
          </button>
        )}
      </div>
    </aside>
  )
}
