import WeaveSwatch from '../inquiries/WeaveSwatch'

const samples = [['Plain', '#e6dcc3'], ['Twill', '#7ad859'], ['Satin', '#f4f5ff'], ['Canvas', '#16205c']] as const

export default function FabricHero() {
  return <section className="fab-hero" aria-labelledby="fabrics-heading">
    <div>
      <h1 id="fabrics-heading">Pick a fabric, get a mill price</h1>
      <p>Choose the cloth, the shades and the metres. We bring you the quote.</p>
      <a className="inq-button fab-button-white" href="/buyer/inquiries/new">Send your own specification</a>
    </div>
    <div className="fab-table" aria-hidden="true">
      {samples.map(([name, dye], index) => <figure key={name} style={{ '--i': index } as React.CSSProperties}>
        <WeaveSwatch className="fab-weave" cell={12} dye={dye} fabricName="" weaveType={name} /><figcaption>{name}</figcaption></figure>)}
    </div>
  </section>
}
