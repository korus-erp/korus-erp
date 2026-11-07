import Image from "next/image";
import { Boxes, LayoutDashboard, Package, ShoppingCart, Sparkles, Store, Wallet, Wrench } from "lucide-react";
import { BorderBeam } from "./components/border-beam";
import { FlowDemo } from "./components/flow-demo";
import { InterestDialog } from "./components/interest-dialog";
import { KorusWordmark } from "./components/korus-wordmark";
import { LandingHeader } from "./components/landing-header";
import { ManifestoReveal, ReadingProgress } from "./components/landing-motion";
import { KORUS_WHATSAPP_INTRO } from "./contact";

const features = [
  { meta: "CATÁLOGO + ESTOQUE", title: <>Cada produto no seu lugar.<br />Cada unidade com história.</>, description: "Custos informados, preços de venda, saldos e movimentações organizados por produto e filial.", art: "art-inventory" },
  { meta: "VENDAS + CAIXA", title: <>A venda termina.<br />O controle continua.</>, description: "A proposta conecta o registro de vendas ao caixa e às movimentações de estoque, mantendo o contexto de cada operação.", art: "art-sale" },
  { meta: "ASSISTÊNCIA TÉCNICA", title: <>Reparo com começo, meio e fim.</>, description: "Um fluxo de ordens de serviço pensado para reunir diagnóstico, orçamento, autorização, peças e garantia.", art: "small-art" },
  { meta: "FILIAIS", title: <>Uma visão. Quantas lojas forem necessárias.</>, description: "Cada filial mantém seu contexto, e as permissões definem quais unidades a administração pode acessar.", art: "small-art" },
  { meta: "CONTROLE", title: <>Mais clareza sobre quem fez o quê.</>, description: "Perfis e filiais delimitam o acesso. Alterações administrativas relevantes mantêm um histórico rastreável.", art: "small-art" },
];

const questions = [
  { question: "O que é o Korus?", answer: "O Korus é um ERP especializado em lojas de celulares, acessórios e assistência técnica. Organiza produtos e estoque e propõe uma gestão conectada para as demais rotinas do negócio." },
  { question: "Como o Korus ajuda a organizar o estoque?", answer: "Entradas, saídas, saldos e histórico de movimentações ajudam a acompanhar as mercadorias por filial e a decidir com informações mais claras." },
  { question: "Como funciona a gestão de vendas e caixa?", answer: "A proposta é relacionar cada venda ao caixa e ao movimento correspondente no estoque. Assim, os registros comerciais fazem sentido em conjunto." },
  { question: "Posso administrar várias filiais?", answer: "O Korus organiza as informações por filial e permite que administradores acessem as unidades autorizadas, sem misturar os dados de cada operação." },
  { question: "O Korus também atende assistências técnicas?", answer: "As ordens de serviço fazem parte da proposta do Korus para conectar diagnóstico, orçamento, autorização, peças utilizadas e garantia ao atendimento." },
  { question: "Posso personalizar a plataforma para minha empresa?", answer: "Sim. O white-label permite personalizar o sistema com o logotipo, as cores e os elementos visuais da sua empresa, criando uma experiência mais profissional e consistente para sua equipe e seus clientes." },
  { question: "Como posso conhecer melhor o Korus?", answer: <>Converse com a equipe pelo <a href={KORUS_WHATSAPP_INTRO} target="_blank" rel="noopener noreferrer">WhatsApp comercial</a>. Você pode contar como funciona sua loja e falar sobre o que precisa organizar.</> },
] as const;

const mockNavigation = [
  { label: "Visão geral", icon: LayoutDashboard },
  { label: "Produtos", icon: Package },
  { label: "Estoque", icon: Boxes },
  { label: "Vendas", icon: ShoppingCart },
  { label: "Caixa", icon: Wallet },
  { label: "Serviços", icon: Wrench },
] as const;

function HeroIllustration() {
  return (
    <div className="hero-visual" role="img" aria-label="Exemplo visual da interface Korus, com dados fictícios de produtos, caixa e ordens de serviço">
      <div className="orbit" aria-hidden="true" />
      <div className="visual-chip">TUDO CONECTADO</div>
      <div className="ui-window" aria-hidden="true">
        <BorderBeam />
        <div className="ui-top"><div className="ui-top-left"><Image className="ui-top-logo" src="/assets/brand/logo-korus.svg" alt="" width={1500} height={1500} /> <span>/</span> workspace</div><span className="ui-top-right">● &nbsp; Filial Centro &nbsp; / &nbsp; Exemplo</span></div>
        <div className="ui-main">
          <div className="ui-side"><div className="ui-brand"><Image className="ui-side-logo" src="/assets/brand/logo-korus.svg" alt="" width={1500} height={1500} /></div>{mockNavigation.map(({ label, icon: Icon }, index) => <div className={`side-line${index === 0 ? " active" : ""}`} key={label}><Icon aria-hidden="true" />{label}</div>)}</div>
          <div className="ui-content">
            <div className="ui-heading"><div><div className="ui-label">CONTEXTO OPERACIONAL / FILIAL SELECIONADA</div><h3>Visão da operação.</h3></div></div>
            <div className="ui-cards">{[["CATÁLOGO", "Produtos"], ["OPERAÇÃO", "Caixa"], ["SERVIÇOS", "OS"]].map(([label, value]) => <div className="ui-card" key={label}><div className="label">{label}</div><div className="icon-data"><i />{value}</div></div>)}</div>
            <div className="ui-table"><div className="ui-table-label"><span>Fluxos em acompanhamento</span></div>
              {[["01", "iPhone 13 · 128 GB", "CATÁLOGO / UNIDADE IDENTIFICADA", "EM ESTOQUE"], ["02", "Venda de acessórios", "VENDAS / CAIXA SELECIONADO", "CONCLUÍDA"], ["03", "OS: Troca de tela", "ASSISTÊNCIA / ORÇAMENTO", "AGUARDANDO"]].map(([number, title, subtitle, status], index) => <div className="ui-row" key={number}><span className="ui-row-index">{number}</span><div><div className="ui-row-title">{title}</div><div className="ui-row-sub">{subtitle}</div></div><span className={`ui-tag${index === 2 ? " orange" : ""}`}>{status}</span></div>)}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function FeatureArt({ kind }: { kind: string }) {
  if (kind === "art-inventory") return <div className="feature-art art-inventory" aria-hidden="true"><span>IMEI / UNIDADE</span></div>;
  if (kind === "art-sale") return <div className="art-sale" aria-hidden="true"><div className="bar" /><div className="bar" /><div className="bar" /><div className="check">✓</div></div>;
  return <div className="small-art" aria-hidden="true" />;
}

export function LandingPage() {
  return (
    <div className="landing">
      <a className="skip-to-content" href="#conteudo">Pular para o conteúdo</a>
      <ReadingProgress />
      <LandingHeader />
      <main id="conteudo">
        <section className="hero" id="inicio">
          <div className="hero-scan" aria-hidden="true" />
          <div className="wrap hero-inner">
            <div className="hero-copy">
              <div className="eyebrow section-index"><span className="mini-line" /> ERP PARA LOJAS DE CELULARES</div>
              <h1>Sua loja<br />cresce.<br /><span>O caos</span><br /><span className="ghost">não precisa.</span></h1>
              <p className="hero-signature">Korus. Inteligência que transforma gestão em resultado.</p>
              <p className="hero-desc">Um ERP especializado em lojas de celulares, acessórios e assistência técnica. Produtos, custos, preços e movimentações organizados dão mais clareza sobre o capital investido em mercadorias. A visão do Korus conecta esse contexto às rotinas de vendas, caixa e serviços.</p>
              <div className="hero-actions"><a href="#plataforma" className="primary-btn">Entenda o Korus</a><a href="#recursos" className="secondary-btn">Explorar recursos</a></div>
              <div className="hero-small eyebrow">ESTOQUE, VENDAS, CAIXA E ASSISTÊNCIA EM CONTEXTO.</div>
            </div>
            <HeroIllustration />
          </div>
        </section>
        <div className="strip" aria-hidden="true"><div className="strip-track">{[0, 1].map((item) => <span className="block" key={item}>PRODUTOS <Sparkles className="dot" /> ESTOQUE <Sparkles className="dot" /> VENDAS <Sparkles className="dot" /> CAIXA <Sparkles className="dot" /> ASSISTÊNCIA TÉCNICA <Sparkles className="dot" /> FILIAIS <Sparkles className="dot" /> UMA OPERAÇÃO. UM SISTEMA. <Sparkles className="dot" /></span>)}</div></div>
        <section id="problema" className="pain"><div className="wrap pain-layout"><div><h2 className="pain-title">O balcão é rápido.<br />A gestão <em>precisa acompanhar.</em></h2><p className="pain-copy">Mercadorias, custos, preços e movimentações precisam ser vistos em conjunto. Quando cada registro fica em um lugar, entender o estoque e decidir uma venda exige mais tempo e confiança em anotações dispersas.</p></div><div><div className="pain-list">{["Mercadorias ocupam capital, mas os saldos ficam dispersos.", "Custos e preços sem organização dificultam decisões de venda.", "Vendas, caixa e serviços geram registros separados.", "Cada filial traz outro contexto para acompanhar."].map((item) => <div className="pain-item" key={item}><p>{item}</p></div>)}</div></div></div></section>
        <section className="connect" id="plataforma"><div className="wrap connect-inner"><div className="connect-head"><div><h2>Quando uma coisa muda,<br />o restante da operação<br /><span className="accent">precisa acompanhar.</span></h2></div><p className="connect-sub">A proposta do Korus aproxima estoque, vendas, caixa e assistência sem perder o contexto de cada filial.</p></div><FlowDemo /></div></section>
        <section id="recursos" className="features"><div className="wrap"><div className="features-head"><div><h2>O que acontece na loja.<br /><span className="features-tint">Finalmente junto.</span></h2></div><p className="features-intro">Registros confiáveis para acompanhar mercadorias, operações e pessoas sem perder a visão do negócio.</p></div><div className="features-grid">{features.map((feature) => <article className="feature" key={feature.meta}><div className="feature-meta"><span>{feature.meta}</span></div><FeatureArt kind={feature.art} /><div className="feature-bottom"><h3>{feature.title}</h3><p>{feature.description}</p></div></article>)}</div></div></section>
        <section className="statement"><ManifestoReveal /></section>
        <section className="wrap branch" id="filiais"><div><h2>Uma loja hoje.<br />Mais filiais amanhã.<br />O controle fica.</h2><p>O Korus organiza empresas e filiais sem misturar operações. A equipe trabalha no contexto certo; a administração acessa as unidades autorizadas e acompanha cada contexto de gestão.</p><div className="branch-note">Cada empresa tem seu ambiente de dados. As informações operacionais respeitam a filial e as permissões de acesso.</div></div><div className="branch-diagram" role="img" aria-label="Exemplo de estrutura: uma empresa com filiais Centro, Norte e Sul"><div className="branch-box"><span className="t">EMPRESA / ADMINISTRAÇÃO</span><strong>Uma visão integrada</strong></div><div className="branch-children">{["Centro", "Norte", "Sul"].map((branch) => <div className="child-box" key={branch}><span className="active-dot" />Filial {branch}</div>)}</div><div className="branch-bottom"><span>EXEMPLO DE ESTRUTURA</span><span>CONTEXTO POR FILIAL / CONTROLE POR PERFIL</span></div></div></section>
        <section className="brand-section"><div className="wrap brand-inner"><div className="brand-canvas" role="img" aria-label="Exemplo de interface com marca e cores personalizadas"><div className="brand-ring" /><span className="brand-mark">WHITE-LABEL / IDENTIDADE VISUAL</span><div className="mock-pane"><div className="mock-top"><Store className="custom-logo" aria-hidden="true" /> SUA MARCA AQUI</div><div className="mock-body"><div className="mock-caption">GESTÃO DA SUA OPERAÇÃO</div><div className="mock-skeleton" /><div className="mock-skeleton short" /><div className="mock-accent" /></div></div><div className="palette"><div className="swatch swatch-green" /><div className="swatch swatch-yellow" /><div className="swatch swatch-bone" /></div></div><div><h2>Seu negócio tem marca própria. Seu sistema também pode ter.</h2><p>Seu negócio merece uma experiência com a sua identidade. Personalize o sistema com seu logotipo, suas cores e elementos visuais que representam sua marca. Do acesso à plataforma aos documentos da operação, ofereça uma experiência mais profissional e consistente para sua equipe e seus clientes.</p></div></div></section>
        <section id="perguntas" className="faq"><div className="wrap faq-inner"><div><h2>Perguntas frequentes.</h2><p className="faq-note">Respostas diretas sobre a gestão de lojas de tecnologia com o Korus.</p></div><div>{questions.map(({ question, answer }) => <details className="faq-item" key={question}><summary>{question}</summary><p>{answer}</p></details>)}</div></div></section>
        <section id="contato" className="final"><div className="wrap final-inner"><h2>Mais controle sobre sua operação.<br /><span>Mais clareza para decidir.</span></h2><p>Estoque, vendas, caixa e assistência em uma gestão conectada. Conheça a proposta do Korus para o seu negócio.</p><InterestDialog /><footer className="footer"><a href="#inicio" className="logo" aria-label="Korus, voltar ao início"><KorusWordmark className="brand-wordmark" /></a><div className="footer-signature">Inteligência que transforma gestão em resultado.</div><div className="footer-right"><a href="#recursos">Recursos</a><a href="#perguntas">FAQ</a><a href="#inicio">Voltar ao topo ↑</a></div></footer></div></section>
      </main>
    </div>
  );
}
