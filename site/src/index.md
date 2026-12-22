---
title: Sabit Hive
summary: Teams of AI agents that build software, write theses and migrate legacy systems. A scheduler, a live monitor, and a team that stops to ask you only when it matters.
---
<section class="hero"><div class="in">
<h1>A team of agents that <em>works while you don't</em></h1>
<p class="lede">Sabit Hive runs teams of AI agents on their own. Give it a goal. It plans, specifies, designs, builds, verifies and documents, and it asks you only when something is urgent. A live monitor shows every message, tool call and handoff as it happens.</p>
<div class="cta"><a class="btn primary" href="getting-started.html">Get started</a><a class="btn ghost" href="concepts.html">How it works</a><a class="btn ghost" href="monitor.html">Tour the monitor</a></div>
<figure><a class="zoom" href="assets/img/monitor-board.png"><img src="assets/img/monitor-board.png" alt="The Sabit Hive monitor: a status panel saying a mockup review needs a decision, the team and the board"></a><figcaption>The monitor in a demo project. One item waits for the owner's review and one agent is working. Demo data, made up for these pages.</figcaption></figure>
</div></section>

<section class="band"><div class="in">
<h2>From a goal to a verified result</h2>
<p class="sub">A small scheduler (plain Go, no model calls) reads the backlog and starts the agent that owns the next step. Each agent does its part and hands over in a file. QA checks independently.</p>
<ol class="flow"><li>spec<small>BA</small></li><li>mockup<small>UX</small></li><li>api<small>architect</small></li><li>build<small>backend, frontend</small></li><li>verify<small>QA</small></li><li>uat<small>PO signs off</small></li><li>userdocs<small>tech writer</small></li><li>done</li></ol>
</div></section>

<section class="band alt"><div class="in">
<h2>Choose the team for the work</h2>
<p class="sub">A preset decides the agents, the stages and what is held for you. Pick one when you create a project.</p>
<div class="cards">
<a class="card" href="software-team.html"><span class="tag">software-engineering</span><h3>Spec-first software</h3><p>Nine agents build a Go and SvelteKit application, from requirements to user docs, with independent verification.</p></a>
<a class="card" href="fde.html"><span class="tag">software-engineering-fde</span><h3>Forward-deployed engineering</h3><p>The same team plus discovery questions, recon of existing code, integration rules and live verification against the running backend.</p></a>
<a class="card" href="thesis.html"><span class="tag">thesis</span><h3>A thesis in Word</h3><p>Import, write, edit, format and find the gaps in a thesis. The result opens in Word without repair.</p></a>
<a class="card" href="migration.html"><span class="tag">legacy-migration</span><h3>Migrate and keep it the same</h3><p>Record the legacy UI and API, build the new one, and prove parity pixel by pixel and answer by answer.</p></a>
</div></div></section>

<section class="band"><div class="in">
<h2>You stay in control, without watching</h2>
<p class="sub">Agents decide inside their expertise and record what they assumed. They stop for you in nine named cases, and you can reply from the monitor, by email link or from Telegram.</p>
<div class="shots">
<figure><a class="zoom" href="assets/img/docs-gallery.png"><img src="assets/img/docs-gallery.png" alt="The mockup gallery in the Docs tab" loading="lazy"></a><figcaption>Mockups, requirements, diagrams and decisions are readable in the page as the team writes them.</figcaption></figure>
<figure><a class="zoom" href="assets/img/viewer-all.png"><img src="assets/img/viewer-all.png" alt="A mockup shown at 360, 768 and 1280 pixels" loading="lazy"></a><figcaption>Mockups open at the exact width of a real device, so the responsive layout you review is the one users get.</figcaption></figure>
</div></div></section>

<section class="band alt"><div class="in">
<h2>Everything you need to run it</h2>
<div class="cards">
<a class="card" href="getting-started.html"><h3>Getting started</h3><p>Requirements, install, your first project and goal.</p></a>
<a class="card" href="goals-and-escalations.html"><h3>Goals and escalations</h3><p>How to write a goal, what the E-codes mean and how to reply.</p></a>
<a class="card" href="browser.html"><h3>Headless browser</h3><p>A browser the hive owns, so agents can look at a page without Playwright's downloads.</p></a>
<a class="card" href="service.html"><h3>Run as a service</h3><p>systemd or launchd, nginx with a login, tokens and safety.</p></a>
<a class="card" href="configuration.html"><h3>Configuration</h3><p>Every setting in <code>swarm.config.json</code> and the environment.</p></a>
<a class="card" href="troubleshooting.html"><h3>Troubleshooting</h3><p>Symptoms, causes and fixes.</p></a>
</div></div></section>
