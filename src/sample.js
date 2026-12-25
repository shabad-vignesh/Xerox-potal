// Generate demo files locally in the browser so every preview opens a real, fictional print file.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { generateId } from './validate'

const ink = rgb(0.1, 0.16, 0.23)
const muted = rgb(0.32, 0.39, 0.45)
const teal = rgb(0.01, 0.42, 0.38)

async function documentFile(name, pages) {
  const pdf = await PDFDocument.create()
  pdf.setTitle(name)
  const regular = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const display = await pdf.embedFont(StandardFonts.TimesRomanBold)

  for (const [index, { title, subtitle, sections, chart }] of pages.entries()) {
    const page = pdf.addPage([595, 842])
    function text(string, top, size, font = regular, color = ink, x = 52) {
      page.drawText(string, { x, y: 842 - top, font, size, color, lineHeight: size * 1.56, maxWidth: 491 })
    }
    function line(top) {
      page.drawLine({ start: { x: 52, y: 842 - top }, end: { x: 543, y: 842 - top }, thickness: 0.6, color: muted })
    }
    page.drawRectangle({ x: 52, y: 788, height: 5, width: 40, color: teal })
    text(title, 101, 33, display)
    text(subtitle, 126, 11, regular, muted)
    line(151)
    let top = 191
    for (const [heading, body] of sections) {
      text(heading.toUpperCase(), top, 10, bold, teal)
      top += 26
      text(body, top, 12)
      top += 18.72 * body.split('\n').length + 32
    }
    if (chart) {
      for (const [i, [label, percent]] of chart.entries()) {
        const y = top + i * 36
        text(label, y, 11, bold)
        page.drawRectangle({ x: 174, y: 842 - y - 2, height: 12, width: percent * 3, color: teal })
        text(percent + '%', y, 11, bold, ink, 184 + percent * 3)
      }
    }
    line(775)
    text('SAMPLE DOCUMENT', 797, 8, bold, muted)
    text((index + 1) + ' / ' + pages.length, 797, 9, regular, muted, 520)
  }

  const bytes = await pdf.save()
  const blob = new Blob([bytes], { type: 'application/pdf' })
  return {
    id: generateId(),
    name: name + '.pdf',
    type: 'application/pdf',
    size: blob.size,
    pageCount: pages.length,
    blob,
  }
}

async function svgToImageFile(name, svg, width, height, mime, quality) {
  const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(svgBlob)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, 0, 0, width, height)
    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Failed to encode sample image'))), mime, quality)
    })
    return {
      id: generateId(),
      name,
      type: mime,
      size: blob.size,
      pageCount: 1,
      blob,
    }
  } finally {
    URL.revokeObjectURL(url)
  }
}

const resume = {
  title: 'Ananya Sharma',
  subtitle: 'Product designer    /    Bengaluru, India    /    ananya@example.com',
  sections: [
    ['Profile', 'I design digital tools for people learning new skills. My work brings together field\nresearch, accessible interfaces and a love of typography.'],
    ['Experience', 'Product designer, Studio Fieldwork                                           2024 - Present\nLed the redesign of a course library used by 15,000 students.\nTested navigation prototypes with learners in four Indian cities.'],
    ['Previous role', 'Design intern, Compass Labs                                                         2023 - 2024\nWorked with engineers to build and document 24 reusable components.\nCreated illustrations and onboarding screens for a reading app.'],
    ['Education', 'Bachelor of Design, Visual Communication                                              2023\nHillview Institute of Design, Bengaluru'],
    ['Skills', 'Interaction design, prototyping, usability testing, Figma, HTML and CSS.'],
  ],
}

const letter = {
  title: 'Ananya Sharma',
  subtitle: resume.subtitle,
  sections: [
    ['Application for product designer', 'Dear Hiring Team,'],
    ['Why I am applying', 'A clear interface can give a learner the confidence to take the next step.\nYour work on tools for first-generation students is close to my own practice.\nI would love to join your team as a product designer.'],
    ['Recent work', 'At Studio Fieldwork, I redesigned a course library after observing how students\nlooked for lessons on mobile devices. We replaced long menus with a short\nlist of recent topics and added an option to save lessons for offline reading.'],
    ['Next steps', 'I would be happy to walk you through the prototypes and what we learned\nfrom the pilot. Thank you for considering my application.'],
    ['Warm regards', 'Ananya Sharma'],
  ],
}

const report = [
  {
    title: 'Getting to campus',
    subtitle: 'Rahul Verma    /    Urban transport project    /    Department of Planning',
    sections: [
      ['Research question', 'How do students travel to campus, and which changes would help them\narrive on time? We interviewed 100 students at the east gate.'],
      ['Method', 'Each participant chose the mode of travel used for the longest part of the trip.\nWe collected 20 responses each morning from Monday through Friday.'],
      ['Survey results', 'Share of respondents by main mode of transport'],
    ],
    chart: [['Bus', 46], ['Bicycle', 25], ['Walking', 18], ['Car', 11]],
  },
  {
    title: 'Making the journey easier',
    subtitle: 'Rahul Verma    /    Urban transport project    /    Department of Planning',
    sections: [
      ['Bus connections', 'Nearly half of the students we spoke to travelled by bus. Several cited the\nlong gap between the 8:10 and 8:50 services as a reason for arriving early.'],
      ['Cycle parking', 'Students often left bicycles near the east gate when the main racks were full.\nA second covered rack could free up space on the footpath.'],
      ['Suggested pilot', 'Trial one additional morning service and a temporary cycle rack for four weeks.\nAsk the same questions at both gates before and after the trial.'],
      ['Limitations', 'Our survey covered one entrance and only morning arrivals. The experiences\nof students who attend evening classes may differ.'],
    ],
  },
]

function coursework(name, author, topic, summary, exercise) {
  return documentFile(name, [{
    title: topic,
    subtitle: author + '    /    Introduction to design    /    Semester 2',
    sections: [
      ['Overview', summary],
      ['Studio exercise', exercise],
      ['Materials', 'A4 paper, pencil, ruler, black marker and a camera for documenting the work.'],
      ['Review notes', ''],
    ],
  }])
}

function portrait() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="700" height="900" viewBox="0 0 350 450">
    <rect width="350" height="450" fill="#d6e8f8"/>
    <path d="M58 362L70 164Q68 34 175 34T280 164L294 362Z" fill="#201a27"/>
    <path d="M0 450Q0 367 92 346L139 324H211L258 346Q350 367 350 450" fill="#233453"/>
    <path d="M134 266V330L175 397L216 330V266Z" fill="#b86b50"/>
    <path d="M135 309L175 397L215 309L245 338L207 394L190 381L175 423L160 381L143 394L105 338Z" fill="#f9fbff"/>
    <g fill="#d78b67">
      <ellipse cx="90" cy="207" rx="16" ry="25"/><ellipse cx="260" cy="207" rx="16" ry="25"/>
      <path d="M89 168Q164 152 190 97Q212 145 261 163L255 218Q253 262 205 296Q175 315 145 296Q97 262 95 218Z"/>
    </g>
    <g id="eye">
      <path d="M111 178Q130 166 155 180" stroke="#432634" stroke-width="6" stroke-linecap="round" fill="none"/>
      <path d="M111 198Q130 182 151 198Q131 213 111 198" fill="#fff"/>
      <circle cx="132" cy="197" r="8" fill="#251927"/><circle cx="134" cy="195" r="2" fill="white"/>
      <circle cx="88" cy="231" r="5" fill="#ffdb7c"/>
    </g>
    <use href="#eye" transform="translate(350 0) scale(-1 1)"/>
    <path d="M174 202L166 229Q174 234 184 230" fill="none" stroke="#b06950" stroke-width="4" stroke-linecap="round"/>
    <path d="M146 253Q175 260 204 253Q175 280 146 253" fill="#973d47"/>
  </svg>`
  return svgToImageFile('Passport Photo.jpg', svg, 700, 900, 'image/jpeg', 0.94)
}

function poster(workshop = false) {
  const [name, title, caption, venue, inkColor, accent] = workshop
    ? ['Workshop Flyer', 'PRINT LAB', 'A hands-on workshop in block printing', '21 MAR   /   10 AM   /   STUDIO 4', '#40144b', '#ffa79b']
    : ['Event Poster', 'OPEN AIR', 'An evening of live music in the park', '12 FEB   /   6 PM   /   CENTRAL LAWN', '#102f34', '#fe724c']
  const petals = Array.from({ length: 12 }, (_, i) =>
    `<ellipse rx="37" ry="104" cy="-88" transform="rotate(${30 * i})"/>`).join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1680" viewBox="0 0 500 700">
    <rect width="500" height="700" fill="#fff4d8"/>
    <g font-family="Arial, sans-serif" text-anchor="middle" fill="${inkColor}">
      <text x="250" y="51" font-size="14" font-weight="bold" letter-spacing="3">CAMPUS ARTS SOCIETY</text>
      <text x="250" y="144" font-size="77" font-weight="bold" letter-spacing="-3">${title}</text>
      <text x="250" y="181" font-size="21">${caption}</text>
      <g transform="translate(250 407)" fill="${accent}">${petals}<circle r="66" fill="${inkColor}"/></g>
      <rect x="28" y="625" width="444" height="48" rx="24"/>
      <text x="250" y="655" font-size="16" font-weight="bold" letter-spacing="1" fill="#fff4d8">${venue}</text>
    </g>
  </svg>`
  return svgToImageFile(name + '.png', svg, 1200, 1680, 'image/png')
}

export async function sampleRequests(now = Date.now()) {
  const groups = await Promise.all([
    Promise.all([documentFile('Resume', [resume]), documentFile('Cover Letter', [letter])]),
    Promise.all([documentFile('Project Report', report)]),
    Promise.all([portrait()]),
    Promise.all([coursework('Assignment', 'Arjun Mehta', 'Light and shadow',
      'An object casts a shadow when it blocks light. The direction and length of\nthe shadow change as the light source moves.',
      'Draw one object in the morning, at noon and in the afternoon. Record the\ntime of each study and compare the three shadows.')]),
    Promise.all([poster()]),
    Promise.all([
      coursework('Module 1', 'Rajnikant Kumar', 'Shape and form', 'A shape is flat. Form adds depth to the composition.', 'Draw a circle, then use shading to turn it into a sphere.'),
      coursework('Module 2', 'Rajnikant Kumar', 'Rhythm', 'Repeated shapes can suggest movement across a page.', 'Make a border with three shapes. Vary the space between them.'),
      coursework('Module 3', 'Rajnikant Kumar', 'Balance', 'Large shapes and dark tones attract attention.', 'Balance one large shape with three smaller shapes.'),
    ]),
    Promise.all([coursework('Class Notes', 'Aditya Singh', 'Letterforms', 'Typography helps readers find their way through a page.', 'Set a heading and a short paragraph in three different typefaces.')]),
    Promise.all([poster(true)]),
  ])

  const rows = [
    ['Ananya Sharma', 2, 'bw', 2, 'pending', 'Please print single-sided.'],
    ['Rahul Verma', 5, 'color', 1, 'pending', 'Staple at the top left.'],
    ['Priya Nair', 8, 'color', 4, 'printing', '35 × 45 mm on glossy paper.'],
    ['Arjun Mehta', 12, 'bw', 1, 'pending'],
    ['Sneha Patel', 18, 'color', 2, 'completed', 'A3 size.'],
    ['Rajnikant Kumar', 27, 'bw', 1, 'pending'],
    ['Aditya Singh', 39, 'bw', 3, 'completed'],
    ['Nisha Gupta', 54, 'color', 1, 'completed'],
  ]

  return rows.map(([customer, age, color, copies, status, notes = ''], i) => ({
    id: generateId(),
    customer,
    color,
    copies,
    pages: '',
    notes,
    status,
    createdAt: new Date(now - age * 60_000).toISOString(),
    files: groups[i],
  }))
}
