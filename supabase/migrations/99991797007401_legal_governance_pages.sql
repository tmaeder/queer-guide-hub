-- Licence and governance documents as pages under /legal.
--
-- The licence, governance and conduct documents added for the transfer to
-- Verein Querverbindung (#6434) lived only in the public repository. This
-- publishes them as CMS pages with parent_slug = 'legal', so they get the
-- policy line layout, a "Last updated" date, and a card on the legal hub,
-- like the Terms and the Privacy Policy.
--
-- The HTML is converted from the repository files as they are on main
-- (LICENSE, DATA-LICENSE.md, TRADEMARKS.md, CODE_OF_CONDUCT.md, SECURITY.md,
-- GOVERNANCE.md, CONTRIBUTING.md). Only three things differ from the files:
-- links between the documents point to the site pages and read as page
-- titles, SECURITY.md's "in this repository" links to the GitHub repository,
-- and every page ends with a link to its repository file. The code licence
-- page opens with one sentence naming AGPL-3.0-only.
--
-- The repository files stay the source. Change a document there and in the
-- CMS together; src/lib/__tests__/legalGovernancePages.test.ts fails when a
-- file gains a heading this migration does not carry.
--
-- ON CONFLICT (slug) DO NOTHING: re-running never overwrites an editor's
-- change. None of the seven slugs was in use in the 2026-10-24 CMS export; if
-- one is taken by an unrelated page by now, the check at the end fails
-- rather than leaving that page at a legal route.

insert into public.cms_pages
  (slug, page_type, parent_slug, title, subtitle, meta_title, meta_description,
   body_html, workflow_state, visibility_level, published_at, updated_at)
values
  ('code-licence', 'page', 'legal', 'Code Licence', 'The source code is free software under the GNU AGPL-3.0.',
   'Code Licence | Queer Guide', 'The source code is free software under the GNU AGPL-3.0.',
   $DOC$<h1>Code Licence</h1>
<p class="legal-intro">The source code of Queer Guide is licensed under the GNU Affero General Public License, version 3 only (AGPL-3.0-only). The full licence text follows.</p>

<p><strong>GNU AFFERO GENERAL PUBLIC LICENSE<br>
Version 3, 19 November 2007</strong></p>
<pre>Copyright (C) 2007 Free Software Foundation, Inc. &lt;http://fsf.org/&gt;</pre>
<p>Everyone is permitted to copy and distribute verbatim copies of this license document, but changing it is not allowed.</p>

<h2 id="preamble">Preamble</h2>
<p>The GNU Affero General Public License is a free, copyleft license for software and other kinds of works, specifically designed to ensure cooperation with the community in the case of network server software.</p>
<p>The licenses for most software and other practical works are designed to take away your freedom to share and change the works. By contrast, our General Public Licenses are intended to guarantee your freedom to share and change all versions of a program--to make sure it remains free software for all its users.</p>
<p>When we speak of free software, we are referring to freedom, not price. Our General Public Licenses are designed to make sure that you have the freedom to distribute copies of free software (and charge for them if you wish), that you receive source code or can get it if you want it, that you can change the software or use pieces of it in new free programs, and that you know you can do these things.</p>
<p>Developers that use our General Public Licenses protect your rights with two steps: (1) assert copyright on the software, and (2) offer you this License which gives you legal permission to copy, distribute and/or modify the software.</p>
<p>A secondary benefit of defending all users' freedom is that improvements made in alternate versions of the program, if they receive widespread use, become available for other developers to incorporate. Many developers of free software are heartened and encouraged by the resulting cooperation. However, in the case of software used on network servers, this result may fail to come about. The GNU General Public License permits making a modified version and letting the public access it on a server without ever releasing its source code to the public.</p>
<p>The GNU Affero General Public License is designed specifically to ensure that, in such cases, the modified source code becomes available to the community. It requires the operator of a network server to provide the source code of the modified version running there to the users of that server. Therefore, public use of a modified version, on a publicly accessible server, gives the public access to the source code of the modified version.</p>
<p>An older license, called the Affero General Public License and published by Affero, was designed to accomplish similar goals. This is a different license, not a version of the Affero GPL, but Affero has released a new version of the Affero GPL which permits relicensing under this license.</p>
<p>The precise terms and conditions for copying, distribution and modification follow.</p>

<h2 id="terms-and-conditions">Terms and conditions</h2>
<p><strong>0. Definitions.</strong></p>
<p>"This License" refers to version 3 of the GNU Affero General Public License.</p>
<p>"Copyright" also means copyright-like laws that apply to other kinds of works, such as semiconductor masks.</p>
<p>"The Program" refers to any copyrightable work licensed under this License. Each licensee is addressed as "you". "Licensees" and "recipients" may be individuals or organizations.</p>
<p>To "modify" a work means to copy from or adapt all or part of the work in a fashion requiring copyright permission, other than the making of an exact copy. The resulting work is called a "modified version" of the earlier work or a work "based on" the earlier work.</p>
<p>A "covered work" means either the unmodified Program or a work based on the Program.</p>
<p>To "propagate" a work means to do anything with it that, without permission, would make you directly or secondarily liable for infringement under applicable copyright law, except executing it on a computer or modifying a private copy. Propagation includes copying, distribution (with or without modification), making available to the public, and in some countries other activities as well.</p>
<p>To "convey" a work means any kind of propagation that enables other parties to make or receive copies. Mere interaction with a user through a computer network, with no transfer of a copy, is not conveying.</p>
<p>An interactive user interface displays "Appropriate Legal Notices" to the extent that it includes a convenient and prominently visible feature that (1) displays an appropriate copyright notice, and (2) tells the user that there is no warranty for the work (except to the extent that warranties are provided), that licensees may convey the work under this License, and how to view a copy of this License. If the interface presents a list of user commands or options, such as a menu, a prominent item in the list meets this criterion.</p>
<p><strong>1. Source Code.</strong></p>
<p>The "source code" for a work means the preferred form of the work for making modifications to it. "Object code" means any non-source form of a work.</p>
<p>A "Standard Interface" means an interface that either is an official standard defined by a recognized standards body, or, in the case of interfaces specified for a particular programming language, one that is widely used among developers working in that language.</p>
<p>The "System Libraries" of an executable work include anything, other than the work as a whole, that (a) is included in the normal form of packaging a Major Component, but which is not part of that Major Component, and (b) serves only to enable use of the work with that Major Component, or to implement a Standard Interface for which an implementation is available to the public in source code form. A "Major Component", in this context, means a major essential component (kernel, window system, and so on) of the specific operating system (if any) on which the executable work runs, or a compiler used to produce the work, or an object code interpreter used to run it.</p>
<p>The "Corresponding Source" for a work in object code form means all the source code needed to generate, install, and (for an executable work) run the object code and to modify the work, including scripts to control those activities. However, it does not include the work's System Libraries, or general-purpose tools or generally available free programs which are used unmodified in performing those activities but which are not part of the work. For example, Corresponding Source includes interface definition files associated with source files for the work, and the source code for shared libraries and dynamically linked subprograms that the work is specifically designed to require, such as by intimate data communication or control flow between those subprograms and other parts of the work.</p>
<p>The Corresponding Source need not include anything that users can regenerate automatically from other parts of the Corresponding Source.</p>
<p>The Corresponding Source for a work in source code form is that same work.</p>
<p><strong>2. Basic Permissions.</strong></p>
<p>All rights granted under this License are granted for the term of copyright on the Program, and are irrevocable provided the stated conditions are met. This License explicitly affirms your unlimited permission to run the unmodified Program. The output from running a covered work is covered by this License only if the output, given its content, constitutes a covered work. This License acknowledges your rights of fair use or other equivalent, as provided by copyright law.</p>
<p>You may make, run and propagate covered works that you do not convey, without conditions so long as your license otherwise remains in force. You may convey covered works to others for the sole purpose of having them make modifications exclusively for you, or provide you with facilities for running those works, provided that you comply with the terms of this License in conveying all material for which you do not control copyright. Those thus making or running the covered works for you must do so exclusively on your behalf, under your direction and control, on terms that prohibit them from making any copies of your copyrighted material outside their relationship with you.</p>
<p>Conveying under any other circumstances is permitted solely under the conditions stated below. Sublicensing is not allowed; section 10 makes it unnecessary.</p>
<p><strong>3. Protecting Users' Legal Rights From Anti-Circumvention Law.</strong></p>
<p>No covered work shall be deemed part of an effective technological measure under any applicable law fulfilling obligations under article 11 of the WIPO copyright treaty adopted on 20 December 1996, or similar laws prohibiting or restricting circumvention of such measures.</p>
<p>When you convey a covered work, you waive any legal power to forbid circumvention of technological measures to the extent such circumvention is effected by exercising rights under this License with respect to the covered work, and you disclaim any intention to limit operation or modification of the work as a means of enforcing, against the work's users, your or third parties' legal rights to forbid circumvention of technological measures.</p>
<p><strong>4. Conveying Verbatim Copies.</strong></p>
<p>You may convey verbatim copies of the Program's source code as you receive it, in any medium, provided that you conspicuously and appropriately publish on each copy an appropriate copyright notice; keep intact all notices stating that this License and any non-permissive terms added in accord with section 7 apply to the code; keep intact all notices of the absence of any warranty; and give all recipients a copy of this License along with the Program.</p>
<p>You may charge any price or no price for each copy that you convey, and you may offer support or warranty protection for a fee.</p>
<p><strong>5. Conveying Modified Source Versions.</strong></p>
<p>You may convey a work based on the Program, or the modifications to produce it from the Program, in the form of source code under the terms of section 4, provided that you also meet all of these conditions:</p>
<pre>    a) The work must carry prominent notices stating that you modified it, and giving a relevant date.</pre>
<pre>    b) The work must carry prominent notices stating that it is released under this License and any conditions added under section 7.  This requirement modifies the requirement in section 4 to "keep intact all notices".</pre>
<pre>    c) You must license the entire work, as a whole, under this License to anyone who comes into possession of a copy.  This License will therefore apply, along with any applicable section 7 additional terms, to the whole of the work, and all its parts, regardless of how they are packaged.  This License gives no permission to license the work in any other way, but it does not invalidate such permission if you have separately received it.</pre>
<pre>    d) If the work has interactive user interfaces, each must display Appropriate Legal Notices; however, if the Program has interactive interfaces that do not display Appropriate Legal Notices, your work need not make them do so.</pre>
<p>A compilation of a covered work with other separate and independent works, which are not by their nature extensions of the covered work, and which are not combined with it such as to form a larger program, in or on a volume of a storage or distribution medium, is called an "aggregate" if the compilation and its resulting copyright are not used to limit the access or legal rights of the compilation's users beyond what the individual works permit. Inclusion of a covered work in an aggregate does not cause this License to apply to the other parts of the aggregate.</p>
<p><strong>6. Conveying Non-Source Forms.</strong></p>
<p>You may convey a covered work in object code form under the terms of sections 4 and 5, provided that you also convey the machine-readable Corresponding Source under the terms of this License, in one of these ways:</p>
<pre>    a) Convey the object code in, or embodied in, a physical product (including a physical distribution medium), accompanied by the Corresponding Source fixed on a durable physical medium customarily used for software interchange.</pre>
<pre>    b) Convey the object code in, or embodied in, a physical product (including a physical distribution medium), accompanied by a written offer, valid for at least three years and valid for as long as you offer spare parts or customer support for that product model, to give anyone who possesses the object code either (1) a copy of the Corresponding Source for all the software in the product that is covered by this License, on a durable physical medium customarily used for software interchange, for a price no more than your reasonable cost of physically performing this conveying of source, or (2) access to copy the Corresponding Source from a network server at no charge.</pre>
<pre>    c) Convey individual copies of the object code with a copy of the written offer to provide the Corresponding Source.  This alternative is allowed only occasionally and noncommercially, and only if you received the object code with such an offer, in accord with subsection 6b.</pre>
<pre>    d) Convey the object code by offering access from a designated place (gratis or for a charge), and offer equivalent access to the Corresponding Source in the same way through the same place at no further charge.  You need not require recipients to copy the Corresponding Source along with the object code.  If the place to copy the object code is a network server, the Corresponding Source may be on a different server (operated by you or a third party) that supports equivalent copying facilities, provided you maintain clear directions next to the object code saying where to find the Corresponding Source.  Regardless of what server hosts the Corresponding Source, you remain obligated to ensure that it is available for as long as needed to satisfy these requirements.</pre>
<pre>    e) Convey the object code using peer-to-peer transmission, provided you inform other peers where the object code and Corresponding Source of the work are being offered to the general public at no charge under subsection 6d.</pre>
<p>A separable portion of the object code, whose source code is excluded from the Corresponding Source as a System Library, need not be included in conveying the object code work.</p>
<p>A "User Product" is either (1) a "consumer product", which means any tangible personal property which is normally used for personal, family, or household purposes, or (2) anything designed or sold for incorporation into a dwelling. In determining whether a product is a consumer product, doubtful cases shall be resolved in favor of coverage. For a particular product received by a particular user, "normally used" refers to a typical or common use of that class of product, regardless of the status of the particular user or of the way in which the particular user actually uses, or expects or is expected to use, the product. A product is a consumer product regardless of whether the product has substantial commercial, industrial or non-consumer uses, unless such uses represent the only significant mode of use of the product.</p>
<p>"Installation Information" for a User Product means any methods, procedures, authorization keys, or other information required to install and execute modified versions of a covered work in that User Product from a modified version of its Corresponding Source. The information must suffice to ensure that the continued functioning of the modified object code is in no case prevented or interfered with solely because modification has been made.</p>
<p>If you convey an object code work under this section in, or with, or specifically for use in, a User Product, and the conveying occurs as part of a transaction in which the right of possession and use of the User Product is transferred to the recipient in perpetuity or for a fixed term (regardless of how the transaction is characterized), the Corresponding Source conveyed under this section must be accompanied by the Installation Information. But this requirement does not apply if neither you nor any third party retains the ability to install modified object code on the User Product (for example, the work has been installed in ROM).</p>
<p>The requirement to provide Installation Information does not include a requirement to continue to provide support service, warranty, or updates for a work that has been modified or installed by the recipient, or for the User Product in which it has been modified or installed. Access to a network may be denied when the modification itself materially and adversely affects the operation of the network or violates the rules and protocols for communication across the network.</p>
<p>Corresponding Source conveyed, and Installation Information provided, in accord with this section must be in a format that is publicly documented (and with an implementation available to the public in source code form), and must require no special password or key for unpacking, reading or copying.</p>
<p><strong>7. Additional Terms.</strong></p>
<p>"Additional permissions" are terms that supplement the terms of this License by making exceptions from one or more of its conditions. Additional permissions that are applicable to the entire Program shall be treated as though they were included in this License, to the extent that they are valid under applicable law. If additional permissions apply only to part of the Program, that part may be used separately under those permissions, but the entire Program remains governed by this License without regard to the additional permissions.</p>
<p>When you convey a copy of a covered work, you may at your option remove any additional permissions from that copy, or from any part of it. (Additional permissions may be written to require their own removal in certain cases when you modify the work.) You may place additional permissions on material, added by you to a covered work, for which you have or can give appropriate copyright permission.</p>
<p>Notwithstanding any other provision of this License, for material you add to a covered work, you may (if authorized by the copyright holders of that material) supplement the terms of this License with terms:</p>
<pre>    a) Disclaiming warranty or limiting liability differently from the terms of sections 15 and 16 of this License; or</pre>
<pre>    b) Requiring preservation of specified reasonable legal notices or author attributions in that material or in the Appropriate Legal Notices displayed by works containing it; or</pre>
<pre>    c) Prohibiting misrepresentation of the origin of that material, or requiring that modified versions of such material be marked in reasonable ways as different from the original version; or</pre>
<pre>    d) Limiting the use for publicity purposes of names of licensors or authors of the material; or</pre>
<pre>    e) Declining to grant rights under trademark law for use of some trade names, trademarks, or service marks; or</pre>
<pre>    f) Requiring indemnification of licensors and authors of that material by anyone who conveys the material (or modified versions of it) with contractual assumptions of liability to the recipient, for any liability that these contractual assumptions directly impose on those licensors and authors.</pre>
<p>All other non-permissive additional terms are considered "further restrictions" within the meaning of section 10. If the Program as you received it, or any part of it, contains a notice stating that it is governed by this License along with a term that is a further restriction, you may remove that term. If a license document contains a further restriction but permits relicensing or conveying under this License, you may add to a covered work material governed by the terms of that license document, provided that the further restriction does not survive such relicensing or conveying.</p>
<p>If you add terms to a covered work in accord with this section, you must place, in the relevant source files, a statement of the additional terms that apply to those files, or a notice indicating where to find the applicable terms.</p>
<p>Additional terms, permissive or non-permissive, may be stated in the form of a separately written license, or stated as exceptions; the above requirements apply either way.</p>
<p><strong>8. Termination.</strong></p>
<p>You may not propagate or modify a covered work except as expressly provided under this License. Any attempt otherwise to propagate or modify it is void, and will automatically terminate your rights under this License (including any patent licenses granted under the third paragraph of section 11).</p>
<p>However, if you cease all violation of this License, then your license from a particular copyright holder is reinstated (a) provisionally, unless and until the copyright holder explicitly and finally terminates your license, and (b) permanently, if the copyright holder fails to notify you of the violation by some reasonable means prior to 60 days after the cessation.</p>
<p>Moreover, your license from a particular copyright holder is reinstated permanently if the copyright holder notifies you of the violation by some reasonable means, this is the first time you have received notice of violation of this License (for any work) from that copyright holder, and you cure the violation prior to 30 days after your receipt of the notice.</p>
<p>Termination of your rights under this section does not terminate the licenses of parties who have received copies or rights from you under this License. If your rights have been terminated and not permanently reinstated, you do not qualify to receive new licenses for the same material under section 10.</p>
<p><strong>9. Acceptance Not Required for Having Copies.</strong></p>
<p>You are not required to accept this License in order to receive or run a copy of the Program. Ancillary propagation of a covered work occurring solely as a consequence of using peer-to-peer transmission to receive a copy likewise does not require acceptance. However, nothing other than this License grants you permission to propagate or modify any covered work. These actions infringe copyright if you do not accept this License. Therefore, by modifying or propagating a covered work, you indicate your acceptance of this License to do so.</p>
<p><strong>10. Automatic Licensing of Downstream Recipients.</strong></p>
<p>Each time you convey a covered work, the recipient automatically receives a license from the original licensors, to run, modify and propagate that work, subject to this License. You are not responsible for enforcing compliance by third parties with this License.</p>
<p>An "entity transaction" is a transaction transferring control of an organization, or substantially all assets of one, or subdividing an organization, or merging organizations. If propagation of a covered work results from an entity transaction, each party to that transaction who receives a copy of the work also receives whatever licenses to the work the party's predecessor in interest had or could give under the previous paragraph, plus a right to possession of the Corresponding Source of the work from the predecessor in interest, if the predecessor has it or can get it with reasonable efforts.</p>
<p>You may not impose any further restrictions on the exercise of the rights granted or affirmed under this License. For example, you may not impose a license fee, royalty, or other charge for exercise of rights granted under this License, and you may not initiate litigation (including a cross-claim or counterclaim in a lawsuit) alleging that any patent claim is infringed by making, using, selling, offering for sale, or importing the Program or any portion of it.</p>
<p><strong>11. Patents.</strong></p>
<p>A "contributor" is a copyright holder who authorizes use under this License of the Program or a work on which the Program is based. The work thus licensed is called the contributor's "contributor version".</p>
<p>A contributor's "essential patent claims" are all patent claims owned or controlled by the contributor, whether already acquired or hereafter acquired, that would be infringed by some manner, permitted by this License, of making, using, or selling its contributor version, but do not include claims that would be infringed only as a consequence of further modification of the contributor version. For purposes of this definition, "control" includes the right to grant patent sublicenses in a manner consistent with the requirements of this License.</p>
<p>Each contributor grants you a non-exclusive, worldwide, royalty-free patent license under the contributor's essential patent claims, to make, use, sell, offer for sale, import and otherwise run, modify and propagate the contents of its contributor version.</p>
<p>In the following three paragraphs, a "patent license" is any express agreement or commitment, however denominated, not to enforce a patent (such as an express permission to practice a patent or covenant not to sue for patent infringement). To "grant" such a patent license to a party means to make such an agreement or commitment not to enforce a patent against the party.</p>
<p>If you convey a covered work, knowingly relying on a patent license, and the Corresponding Source of the work is not available for anyone to copy, free of charge and under the terms of this License, through a publicly available network server or other readily accessible means, then you must either (1) cause the Corresponding Source to be so available, or (2) arrange to deprive yourself of the benefit of the patent license for this particular work, or (3) arrange, in a manner consistent with the requirements of this License, to extend the patent license to downstream recipients. "Knowingly relying" means you have actual knowledge that, but for the patent license, your conveying the covered work in a country, or your recipient's use of the covered work in a country, would infringe one or more identifiable patents in that country that you have reason to believe are valid.</p>
<p>If, pursuant to or in connection with a single transaction or arrangement, you convey, or propagate by procuring conveyance of, a covered work, and grant a patent license to some of the parties receiving the covered work authorizing them to use, propagate, modify or convey a specific copy of the covered work, then the patent license you grant is automatically extended to all recipients of the covered work and works based on it.</p>
<p>A patent license is "discriminatory" if it does not include within the scope of its coverage, prohibits the exercise of, or is conditioned on the non-exercise of one or more of the rights that are specifically granted under this License. You may not convey a covered work if you are a party to an arrangement with a third party that is in the business of distributing software, under which you make payment to the third party based on the extent of your activity of conveying the work, and under which the third party grants, to any of the parties who would receive the covered work from you, a discriminatory patent license (a) in connection with copies of the covered work conveyed by you (or copies made from those copies), or (b) primarily for and in connection with specific products or compilations that contain the covered work, unless you entered into that arrangement, or that patent license was granted, prior to 28 March 2007.</p>
<p>Nothing in this License shall be construed as excluding or limiting any implied license or other defenses to infringement that may otherwise be available to you under applicable patent law.</p>
<p><strong>12. No Surrender of Others' Freedom.</strong></p>
<p>If conditions are imposed on you (whether by court order, agreement or otherwise) that contradict the conditions of this License, they do not excuse you from the conditions of this License. If you cannot convey a covered work so as to satisfy simultaneously your obligations under this License and any other pertinent obligations, then as a consequence you may not convey it at all. For example, if you agree to terms that obligate you to collect a royalty for further conveying from those to whom you convey the Program, the only way you could satisfy both those terms and this License would be to refrain entirely from conveying the Program.</p>
<p><strong>13. Remote Network Interaction; Use with the GNU General Public License.</strong></p>
<p>Notwithstanding any other provision of this License, if you modify the Program, your modified version must prominently offer all users interacting with it remotely through a computer network (if your version supports such interaction) an opportunity to receive the Corresponding Source of your version by providing access to the Corresponding Source from a network server at no charge, through some standard or customary means of facilitating copying of software. This Corresponding Source shall include the Corresponding Source for any work covered by version 3 of the GNU General Public License that is incorporated pursuant to the following paragraph.</p>
<p>Notwithstanding any other provision of this License, you have permission to link or combine any covered work with a work licensed under version 3 of the GNU General Public License into a single combined work, and to convey the resulting work. The terms of this License will continue to apply to the part which is the covered work, but the work with which it is combined will remain governed by version 3 of the GNU General Public License.</p>
<p><strong>14. Revised Versions of this License.</strong></p>
<p>The Free Software Foundation may publish revised and/or new versions of the GNU Affero General Public License from time to time. Such new versions will be similar in spirit to the present version, but may differ in detail to address new problems or concerns.</p>
<p>Each version is given a distinguishing version number. If the Program specifies that a certain numbered version of the GNU Affero General Public License "or any later version" applies to it, you have the option of following the terms and conditions either of that numbered version or of any later version published by the Free Software Foundation. If the Program does not specify a version number of the GNU Affero General Public License, you may choose any version ever published by the Free Software Foundation.</p>
<p>If the Program specifies that a proxy can decide which future versions of the GNU Affero General Public License can be used, that proxy's public statement of acceptance of a version permanently authorizes you to choose that version for the Program.</p>
<p>Later license versions may give you additional or different permissions. However, no additional obligations are imposed on any author or copyright holder as a result of your choosing to follow a later version.</p>
<p><strong>15. Disclaimer of Warranty.</strong></p>
<p>THERE IS NO WARRANTY FOR THE PROGRAM, TO THE EXTENT PERMITTED BY APPLICABLE LAW. EXCEPT WHEN OTHERWISE STATED IN WRITING THE COPYRIGHT HOLDERS AND/OR OTHER PARTIES PROVIDE THE PROGRAM "AS IS" WITHOUT WARRANTY OF ANY KIND, EITHER EXPRESSED OR IMPLIED, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE. THE ENTIRE RISK AS TO THE QUALITY AND PERFORMANCE OF THE PROGRAM IS WITH YOU. SHOULD THE PROGRAM PROVE DEFECTIVE, YOU ASSUME THE COST OF ALL NECESSARY SERVICING, REPAIR OR CORRECTION.</p>
<p><strong>16. Limitation of Liability.</strong></p>
<p>IN NO EVENT UNLESS REQUIRED BY APPLICABLE LAW OR AGREED TO IN WRITING WILL ANY COPYRIGHT HOLDER, OR ANY OTHER PARTY WHO MODIFIES AND/OR CONVEYS THE PROGRAM AS PERMITTED ABOVE, BE LIABLE TO YOU FOR DAMAGES, INCLUDING ANY GENERAL, SPECIAL, INCIDENTAL OR CONSEQUENTIAL DAMAGES ARISING OUT OF THE USE OR INABILITY TO USE THE PROGRAM (INCLUDING BUT NOT LIMITED TO LOSS OF DATA OR DATA BEING RENDERED INACCURATE OR LOSSES SUSTAINED BY YOU OR THIRD PARTIES OR A FAILURE OF THE PROGRAM TO OPERATE WITH ANY OTHER PROGRAMS), EVEN IF SUCH HOLDER OR OTHER PARTY HAS BEEN ADVISED OF THE POSSIBILITY OF SUCH DAMAGES.</p>
<p><strong>17. Interpretation of Sections 15 and 16.</strong></p>
<p>If the disclaimer of warranty and limitation of liability provided above cannot be given local legal effect according to their terms, reviewing courts shall apply local law that most closely approximates an absolute waiver of all civil liability in connection with the Program, unless a warranty or assumption of liability accompanies a copy of the Program in return for a fee.</p>
<p><strong>End of terms and conditions</strong></p>

<h2 id="how-to-apply">How to Apply These Terms to Your New Programs</h2>
<p>If you develop a new program, and you want it to be of the greatest possible use to the public, the best way to achieve this is to make it free software which everyone can redistribute and change under these terms.</p>
<p>To do so, attach the following notices to the program. It is safest to attach them to the start of each source file to most effectively state the exclusion of warranty; and each file should have at least the "copyright" line and a pointer to where the full notice is found.</p>
<pre>     &lt;one line to give the program's name and a brief idea of what it does.&gt;
     Copyright (C) &lt;year&gt;  &lt;name of author&gt;</pre>
<pre>     This program is free software: you can redistribute it and/or modify it under the terms of the GNU Affero General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version.</pre>
<pre>     This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the GNU Affero General Public License for more details.</pre>
<pre>     You should have received a copy of the GNU Affero General Public License along with this program.  If not, see &lt;http://www.gnu.org/licenses/&gt;.</pre>
<p>Also add information on how to contact you by electronic and paper mail.</p>
<p>If your software can interact with users remotely through a computer network, you should also make sure that it provides a way for users to get its source. For example, if your program is a web application, its interface could display a "Source" link that leads users to an archive of the code. There are many ways you could offer source, and different solutions will be better for different programs; see section 13 for the specific requirements.</p>
<p>You should also get your employer (if you work as a programmer) or school, if any, to sign a "copyright disclaimer" for the program, if necessary. For more information on this, and how to apply and follow the GNU AGPL, see &lt;http://www.gnu.org/licenses/&gt;.</p>

<p>This text is also published as <a href="https://github.com/tmaeder/queer-guide-hub/blob/main/LICENSE">LICENSE</a> in the public repository.</p>
$DOC$,
   'published', 'public', now(), now())
on conflict (slug) do nothing;

insert into public.cms_pages
  (slug, page_type, parent_slug, title, subtitle, meta_title, meta_description,
   body_html, workflow_state, visibility_level, published_at, updated_at)
values
  ('data-licence', 'page', 'legal', 'Data and Content Licence', 'What you may reuse, and under which licence.',
   'Data and Content Licence | Queer Guide', 'What you may reuse, and under which licence.',
   $DOC$<h1>Data and Content Licence</h1>
<p class="legal-intro">The source code in this repository is licensed under the <a href="/code-licence">GNU AGPL-3.0</a>. The content and data shown on <a href="https://queer.guide">queer.guide</a> are <strong>not</strong> covered by that licence. Different rules apply depending on where the content comes from.</p>

<h2 id="overview">Overview</h2>
<table>
<thead><tr><th>Content</th><th>Licence or terms</th></tr></thead>
<tbody>
<tr><td>Source code</td><td><a href="/code-licence">GNU AGPL-3.0</a></td></tr>
<tr><td>Editorial texts written by Queer Guide (guides, country pages, articles)</td><td><a href="https://creativecommons.org/licenses/by-nc-sa/4.0/">CC BY-NC-SA 4.0</a>, unless marked otherwise</td></tr>
<tr><td>Equality score and tier on the rights pages, and the score columns of <code>rights-by-country.csv</code> / <code>.json</code></td><td><a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a></td></tr>
<tr><td>Legal-status columns of the rights data</td><td>© ILGA World Database, not covered by our licence</td></tr>
<tr><td>Data from OpenStreetMap, Countries States Cities Database, mledoze/countries</td><td><a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL 1.0</a>, credit the original source</td></tr>
<tr><td>Data from Wikipedia</td><td><a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA</a>, credit Wikipedia</td></tr>
<tr><td>Data from Wikidata</td><td><a href="https://creativecommons.org/publicdomain/zero/1.0/">CC0</a></td></tr>
<tr><td>Data from GeoNames and World Bank Open Data</td><td><a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>, credit the original source</td></tr>
<tr><td>Data from the CIA World Factbook and OurAirports</td><td>Public domain</td></tr>
<tr><td>Venue, event and other records from third-party directories (for example Spartacus and GayCities)</td><td>Remain subject to their providers' terms. We do not grant any licence to them</td></tr>
<tr><td>Content submitted by members (entries, corrections, reviews, comments, photos)</td><td>Copyright remains with the member. Used by Verein Querverbindung under the licence in the <a href="/terms">Terms of Service</a></td></tr>
<tr><td>Images</td><td>As stated in each image's credit</td></tr>
<tr><td>Name and logo "Queer Guide" / "queer.guide"</td><td>Not openly licensed, see <a href="/trademarks">Trademark Policy</a></td></tr>
</tbody>
</table>
<p>The <a href="/about">About page</a> lists our sources and their licences in full. A source's own licence always takes precedence over this summary.</p>

<h2 id="using-queer-guide-content">Using Queer Guide content</h2>
<ul>
<li><strong>Reading and sharing:</strong> you may read public content on the website, through the public API, the public MCP server and the CLI, and share links to it.</li>
<li><strong>Editorial texts:</strong> you may share and adapt them for non-commercial purposes, with credit ("© Queer Guide, CC BY-NC-SA 4.0" and a link to the page) and under the same licence.</li>
<li><strong>Open data:</strong> where a record comes from an openly licensed source, you may use it under that source's licence. Take it from the original source where you can.</li>
<li><strong>The database as a whole:</strong> the selection, verification, corrections and structure added by Queer Guide are not openly licensed. Bulk export, mirroring, use for a competing directory and use for training AI models need our written permission, as set out in the <a href="/terms">Terms of Service</a>.</li>
</ul>

<h2 id="what-is-never-shared">What is never shared</h2>
<p>Personal data is never published or licensed. This includes accounts, profiles, dating and intimate profile information, messages, friendships, groups, trips, check-ins, reports, moderation records and logs. It is processed only to provide the service, as described in the <a href="/privacy">Privacy Policy</a>.</p>

<h2 id="questions-and-permissions">Questions and permissions</h2>
<p>Ask through the <a href="/contact">Contact page</a> or at <a href="mailto:legal@queer.guide">legal@queer.guide</a>.</p>

<p>This text is also published as <a href="https://github.com/tmaeder/queer-guide-hub/blob/main/DATA-LICENSE.md">DATA-LICENSE.md</a> in the public repository.</p>
$DOC$,
   'published', 'public', now(), now())
on conflict (slug) do nothing;

insert into public.cms_pages
  (slug, page_type, parent_slug, title, subtitle, meta_title, meta_description,
   body_html, workflow_state, visibility_level, published_at, updated_at)
values
  ('trademarks', 'page', 'legal', 'Trademark Policy', 'When you may use the Queer Guide name and logo.',
   'Trademark Policy | Queer Guide', 'When you may use the Queer Guide name and logo.',
   $DOC$<h1>Trademark Policy</h1>
<p class="legal-intro">The code of queer.guide is free software under the <a href="/code-licence">AGPL-3.0</a>. The <strong>names "Queer Guide" and "queer.guide" and the logo</strong> are not covered by that licence. They belong to Verein Querverbindung, Zurich.</p>

<h2 id="why-this-policy-exists">Why this policy exists</h2>
<p>People rely on queer.guide to find safe places and trustworthy information. A copy that looks like the official service but is run by someone else could be used to collect data about LGBTQ+ people or to mislead them. This policy protects users from that, while keeping the code free for everyone.</p>

<h2 id="what-you-may-do-without-asking">What you may do without asking</h2>
<ul>
<li>Use the name to refer to the project accurately, for example "built on queer.guide" or "a fork of queer.guide".</li>
<li>Use the name and logo in articles, talks, reviews and educational material about the project.</li>
<li>Run your own instance of the code under a <strong>different name and logo</strong>.</li>
</ul>

<h2 id="what-requires-written-permission">What requires written permission</h2>
<ul>
<li>Running a public service under the name "Queer Guide" or "queer.guide", or a confusingly similar name or domain.</li>
<li>Using the logo or name for a fork, a product, merchandise, an app in an app store, or fundraising.</li>
<li>Any use that suggests your service is official, endorsed by, or affiliated with queer.guide or Verein Querverbindung.</li>
</ul>

<h2 id="if-you-run-a-fork">If you run a fork</h2>
<ul>
<li>Remove the queer.guide name and logo from the user interface, app metadata, emails and domain.</li>
<li>State clearly that your service is independent and that you are responsible for the data it processes.</li>
</ul>

<h2 id="contact">Contact</h2>
<p>Requests and questions: <a href="mailto:legal@queer.guide">legal@queer.guide</a>. Logo files and usage rules: <a href="/brand">queer.guide/brand</a>.</p>

<p>This text is also published as <a href="https://github.com/tmaeder/queer-guide-hub/blob/main/TRADEMARKS.md">TRADEMARKS.md</a> in the public repository.</p>
$DOC$,
   'published', 'public', now(), now())
on conflict (slug) do nothing;

insert into public.cms_pages
  (slug, page_type, parent_slug, title, subtitle, meta_title, meta_description,
   body_html, workflow_state, visibility_level, published_at, updated_at)
values
  ('code-of-conduct', 'page', 'legal', 'Code of Conduct', 'How we treat each other, and how to report a violation.',
   'Code of Conduct | Queer Guide', 'How we treat each other, and how to report a violation.',
   $DOC$<h1>Code of Conduct</h1>
<p class="legal-intro">queer.guide adopts the <strong><a href="https://www.contributor-covenant.org/version/3/0/code_of_conduct/">Contributor Covenant, version 3.0</a></strong> as its Code of Conduct. It applies to everyone in all project spaces, including the repositories, issue trackers, discussions, chat channels and events, and to anyone representing the project elsewhere.</p>
<p>The sections below add project-specific details. Where they are more specific, they take precedence.</p>

<h2 id="our-commitment">Our commitment</h2>
<p>queer.guide exists for LGBTQ+ people and their communities. We expect participants to respect everyone's identity, including their name and pronouns. Misgendering, deadnaming, outing someone, questioning someone's identity, and queer-, trans-, inter- or enbyphobic remarks are violations of this Code of Conduct, whether intended as a joke or not.</p>

<h2 id="privacy-and-safety">Privacy and safety</h2>
<ul>
<li><strong>Outing or doxxing is a serious violation.</strong> Never share information that reveals someone's identity, location, orientation, gender identity or other personal details without their explicit consent.</li>
<li>Screenshots of private conversations may only be shared with the moderators when reporting a violation.</li>
</ul>

<h2 id="reporting">Reporting</h2>
<p>Report violations with the <strong>Report</strong> button on the content or profile, or through the <a href="/contact">Contact page</a>. For conduct in this repository, use the Contact page.</p>
<ul>
<li>Reports are handled confidentially. We share the reporter's identity only with the moderators who handle the report, and only with the reporter's consent beyond that.</li>
<li>Anonymous reports are accepted.</li>
<li>If a report concerns a moderator, that moderator is excluded from handling it. You may also write directly to the Board of Verein Querverbindung at <a href="mailto:legal@queer.guide">legal@queer.guide</a>.</li>
<li>We acknowledge reports within <strong>5 working days</strong>.</li>
</ul>

<h2 id="enforcement">Enforcement</h2>
<p>The community moderators named by the Board enforce this Code of Conduct, following the enforcement ladder of the Contributor Covenant 3.0. The safety of those affected comes before the comfort of the person who violated it.</p>

<p>This text is also published as <a href="https://github.com/tmaeder/queer-guide-hub/blob/main/CODE_OF_CONDUCT.md">CODE_OF_CONDUCT.md</a> in the public repository.</p>
$DOC$,
   'published', 'public', now(), now())
on conflict (slug) do nothing;

insert into public.cms_pages
  (slug, page_type, parent_slug, title, subtitle, meta_title, meta_description,
   body_html, workflow_state, visibility_level, published_at, updated_at)
values
  ('security-policy', 'page', 'legal', 'Security Policy', 'How to report a vulnerability privately.',
   'Security Policy | Queer Guide', 'How to report a vulnerability privately.',
   $DOC$<h1>Security Policy</h1>
<p class="legal-intro">Queer Guide handles sensitive data: location traces for LGBTQ+ travelers in jurisdictions where being out is dangerous, account credentials, payment metadata, and user submissions. We take security reports seriously.</p>
<p>Queer Guide is operated by Verein Querverbindung, Zurich, Switzerland.</p>

<h2 id="supported-versions">Supported versions</h2>
<p>Only the latest commit on <code>main</code> (deployed to <a href="https://queer.guide">queer.guide</a>) is supported. There are no maintained release branches.</p>
<table>
<thead><tr><th>Version</th><th>Supported</th></tr></thead>
<tbody>
<tr><td><code>main</code> (live)</td><td>Yes</td></tr>
<tr><td>Anything older</td><td>No</td></tr>
</tbody>
</table>

<h2 id="reporting-a-vulnerability">Reporting a vulnerability</h2>
<p><strong>Please do not open a public GitHub issue for security reports.</strong></p>
<p>Report privately through either channel:</p>
<ul>
<li>GitHub: <strong>Security → Report a vulnerability</strong> (private vulnerability reporting) in the <a href="https://github.com/tmaeder/queer-guide-hub/security">GitHub repository</a></li>
<li>Email: <strong>security@queer.guide</strong> (or <strong>tmaeder@me.com</strong> if the security alias bounces)</li>
</ul>
<p>If the issue is urgent (active exploitation, credential leak, PII exposure), put <code>URGENT</code> in the subject.</p>
<p>Please include:</p>
<ul>
<li>A clear description of the vulnerability.</li>
<li>Steps to reproduce (URL, account role, payload, etc.).</li>
<li>Impact — what an attacker could do.</li>
<li>Your name/handle if you'd like to be credited.</li>
</ul>
<p>Do not include other members' personal data in your report beyond what is needed to show the problem, and do not keep any data you came across.</p>

<h2 id="what-to-expect">What to expect</h2>
<ul>
<li><strong>Acknowledgement:</strong> within 72 hours.</li>
<li><strong>Triage update:</strong> within 7 days, including severity assessment and rough fix timeline.</li>
<li><strong>Fix + disclosure:</strong> critical issues patched and deployed within 14 days. Lower-severity issues may take longer.</li>
<li><strong>Credit:</strong> with your permission, we'll credit you in the release notes once a fix has shipped.</li>
</ul>

<h2 id="scope">Scope</h2>
<p>In scope:</p>
<ul>
<li><code>queer.guide</code> and any <code>*.queer.guide</code> subdomain</li>
<li>The Supabase project <code>xqeacpakadqfxjxjcewc</code> (edge functions, RLS, auth flows)</li>
<li>Cloudflare Workers in this repo (<code>workers/*</code>)</li>
<li>The Chrome extension (<code>extension/</code>)</li>
</ul>
<p>Out of scope:</p>
<ul>
<li>Social engineering of staff or moderators</li>
<li>Physical attacks</li>
<li>Denial-of-service testing against production</li>
<li>Findings from automated scanners with no proven impact</li>
<li>Vulnerabilities requiring a rooted device or already-compromised browser</li>
</ul>

<h2 id="safe-harbor">Safe harbor</h2>
<p>We will not pursue legal action against researchers who:</p>
<ul>
<li>Make a good-faith effort to avoid privacy violations, service disruption, and data destruction.</li>
<li>Report through the channel above before any public disclosure.</li>
<li>Give us reasonable time to fix the issue before disclosing it.</li>
</ul>

<h2 id="things-we-already-know">Things we already know</h2>
<p>Before reporting, check <code>docs/</code>:</p>
<ul>
<li><code>docs/rls-audit.md</code> — Row-Level Security review</li>
<li><code>docs/security-definer-function-audit.md</code> — SECURITY DEFINER function review</li>
<li><code>docs/architecture-guardrails.md</code> — security boundaries we maintain</li>
</ul>
<p>If your finding is already documented there, we'd still like to hear how you'd improve the mitigation.</p>

<p>This text is also published as <a href="https://github.com/tmaeder/queer-guide-hub/blob/main/SECURITY.md">SECURITY.md</a> in the public repository.</p>
$DOC$,
   'published', 'public', now(), now())
on conflict (slug) do nothing;

insert into public.cms_pages
  (slug, page_type, parent_slug, title, subtitle, meta_title, meta_description,
   body_html, workflow_state, visibility_level, published_at, updated_at)
values
  ('governance', 'page', 'legal', 'Governance', 'Who decides what, and how.',
   'Governance | Queer Guide', 'Who decides what, and how.',
   $DOC$<h1>Governance</h1>
<p class="legal-intro">queer.guide is a community-led, privacy-first project. This document explains who decides what, and how.</p>

<h2 id="steward">Steward</h2>
<p>The project is stewarded by <strong>Verein Querverbindung</strong>, an association under Swiss law (Art. 60 ff. ZGB) with its seat in Zurich.</p>
<p>The association holds:</p>
<ul>
<li>the code repositories and the GitHub organisation (the repository currently lives under the personal account <code>tmaeder</code> and is to be transferred)</li>
<li>the domain <code>queer.guide</code> and all related domains</li>
<li>the name and logo "queer.guide" (see <a href="/trademarks">Trademark Policy</a>)</li>
<li>the production infrastructure and all personal data processed by the official service</li>
</ul>
<p>Contributors keep the copyright to their contributions. The code is licensed under the <a href="/code-licence">GNU Affero General Public License v3.0</a>, the data and content under the terms in <a href="/data-licence">Data and Content Licence</a>.</p>

<h2 id="transition-to-the-association">Transition to the association</h2>
<p>Queer Guide was built by Tobias Mäder before Verein Querverbindung was founded in Zurich on 9 December 2026. Until the transfer is complete:</p>
<ul>
<li>Tobias Mäder grants Verein Querverbindung a licence to use, operate and further develop the existing code, content and brand, and the right to publish the code under the licence in <a href="/code-licence">Code Licence</a>. <strong>[to be confirmed in a written agreement]</strong></li>
<li>Domain, GitHub repository, Supabase, Cloudflare and other accounts are transferred to the association, or held in trust for it, as set out in that agreement.</li>
</ul>

<h2 id="roles">Roles</h2>
<table>
<thead><tr><th>Role</th><th>Who</th><th>Responsibilities</th></tr></thead>
<tbody>
<tr><td><strong>Contributor</strong></td><td>Anyone who opens an issue, a pull request or a discussion</td><td>Follows the <a href="/code-of-conduct">Code of Conduct</a> and <a href="/contributing">Contributing</a></td></tr>
<tr><td><strong>Maintainer</strong></td><td>Appointed by the Board</td><td>Reviews and merges pull requests, triages issues, cuts releases, for one or more areas (e.g. web app, maps, search, mobile, data)</td></tr>
<tr><td><strong>Security team</strong></td><td>At least two maintainers named by the Board</td><td>Handles vulnerability reports according to <a href="/security-policy">Security Policy</a></td></tr>
<tr><td><strong>Community moderators</strong></td><td>Named by the Board, not necessarily maintainers</td><td>Enforce the Code of Conduct</td></tr>
<tr><td><strong>Board (Vorstand)</strong></td><td>Elected by the General Assembly of Verein Querverbindung</td><td>Sets direction and priorities, appoints and removes maintainers and moderators, decides on licences, trademarks and anything affecting user privacy</td></tr>
</tbody>
</table>
<p>The current maintainers are listed in <a href="https://github.com/tmaeder/queer-guide-hub/blob/main/MAINTAINERS.md">MAINTAINERS.md</a>.</p>

<h2 id="how-decisions-are-made">How decisions are made</h2>
<ol>
<li><strong>Everyday changes</strong> (bug fixes, small features, docs): one approving review by a maintainer of the affected area, no open objections. Maintainers may not approve their own pull requests.</li>
<li><strong>Significant changes</strong> (new features, new dependencies or third-party services, changes to data models or public APIs): proposed in an issue labelled <code>proposal</code>, open for at least <strong>7 days</strong>, then decided by the maintainers by lazy consensus. If a maintainer objects and no agreement is reached, the Board decides.</li>
<li><strong>Reserved decisions</strong>, always decided by the Board:</li>
</ol>
<ul>
<li>anything that changes which personal data is collected, how long it is kept, or who it is shared with</li>
<li>adding a third-party service that processes user data</li>
<li>licence changes and trademark questions</li>
<li>appointing or removing maintainers and moderators</li>
</ul>

<h2 id="privacy-is-a-hard-constraint">Privacy is a hard constraint</h2>
<p>No decision process can override the project's privacy principles. Any change that weakens user privacy, introduces tracking, or sends user data to a third party without an explicit, documented legal basis and Board approval will be rejected, regardless of its technical merit.</p>

<h2 id="becoming-a-maintainer">Becoming a maintainer</h2>
<p>Contributors who have made sustained, high-quality contributions for at least three months and who know the Code of Conduct can be nominated by any maintainer. The Board decides. Maintainers who are inactive for six months may be moved to emeritus status, with thanks.</p>

<h2 id="changing-this-document">Changing this document</h2>
<p>Changes to this document are proposed as a pull request and require Board approval.</p>

<p>This text is also published as <a href="https://github.com/tmaeder/queer-guide-hub/blob/main/GOVERNANCE.md">GOVERNANCE.md</a> in the public repository.</p>
$DOC$,
   'published', 'public', now(), now())
on conflict (slug) do nothing;

insert into public.cms_pages
  (slug, page_type, parent_slug, title, subtitle, meta_title, meta_description,
   body_html, workflow_state, visibility_level, published_at, updated_at)
values
  ('contributing', 'page', 'legal', 'Contributing', 'How to contribute code, data and translations.',
   'Contributing | Queer Guide', 'How to contribute code, data and translations.',
   $DOC$<h1>Contributing to queer.guide</h1>
<p class="legal-intro">Thank you for helping build a safer, more useful guide for LGBTQ+ people worldwide. Contributions of every kind are welcome: code, data, translations, design, documentation and feedback.</p>
<p>By participating you agree to follow our <a href="/code-of-conduct">Code of Conduct</a>.</p>

<h2 id="before-you-start">Before you start</h2>
<ul>
<li><strong>Bugs and ideas:</strong> open an issue first, so we can agree on the approach before you invest time.</li>
<li><strong>Security vulnerabilities:</strong> do <strong>not</strong> open a public issue. Follow <a href="/security-policy">Security Policy</a>.</li>
<li><strong>Bigger changes:</strong> see the proposal process in <a href="/governance">Governance</a>.</li>
</ul>

<h2 id="privacy-rules-for-every-contribution">Privacy rules for every contribution</h2>
<p>queer.guide serves people who may be at risk if their data leaks. These rules are not optional:</p>
<ul>
<li><strong>Never include real personal data</strong> in issues, pull requests, screenshots, logs, test fixtures or seed data. Use clearly fictional examples.</li>
<li><strong>No advertising, no cross-site tracking.</strong> Analytics and error diagnostics stay first-party or consent-gated as described in the <a href="/cookies">Cookie Policy</a>. Adding a new third-party service that receives user data needs prior Board approval and an update of the Privacy Policy.</li>
<li><strong>Respect the gates.</strong> Never weaken sign-in, age (18+), consent or country-safety gates, and never expose gated content (for example venues in criminalising countries or cruising spots) on public surfaces, the public API or the public MCP server.</li>
<li><strong>No secrets in the repository.</strong> API keys, tokens and credentials belong in environment variables or the secret store, never in code or commit history.</li>
<li><strong>Do not publish abuse-prevention details.</strong> Moderation rules, spam heuristics and rate-limit thresholds are kept out of the public repository. If your change touches them, contact the maintainers privately.</li>
<li>New data fields need a stated purpose and a retention period in the pull request description.</li>
</ul>

<h2 id="developer-certificate-of-origin-dco">Developer Certificate of Origin (DCO)</h2>
<p>We use the <a href="https://developercertificate.org/">Developer Certificate of Origin 1.1</a> instead of a contributor licence agreement. You keep the copyright to your work.</p>
<p>By adding a <code>Signed-off-by</code> line to each commit, you certify that you wrote the contribution or otherwise have the right to submit it under the project's licences:</p>
<pre><code>Signed-off-by: Your Name &lt;you@example.org&gt;</code></pre>
<p>Git adds it for you with:</p>
<pre><code>git commit -s</code></pre>
<p>You may sign off with a chosen name or pseudonym, as long as it is one you use consistently and we can reach you under. Pull requests without sign-off cannot be merged.</p>

<h2 id="workflow">Workflow</h2>
<ol>
<li>Fork the repository and create a branch from <code>main</code>.</li>
<li>Keep each pull request focused on one change.</li>
<li>Add or update tests where it makes sense.</li>
<li>Make sure linting, type checks and tests pass locally.</li>
<li>Describe <strong>what</strong> changed and <strong>why</strong>, and link the related issue.</li>
<li>A maintainer reviews it. Please respond to review comments; we will do the same.</li>
</ol>

<h2 id="contributing-data">Contributing data</h2>
<p>Venue, event and resource data is governed by <a href="/data-licence">Data and Content Licence</a>. Every imported record must keep its source and licence.</p>
<ul>
<li>By submitting data or editorial text, you grant Verein Querverbindung a non-exclusive, worldwide, royalty-free, perpetual licence to use, edit, publish and sublicense it as part of queer.guide, including under the licences in DATA-LICENSE.md. You keep your rights to your contribution.</li>
<li>Only submit information that is public or that you have the right to share.</li>
<li>Never add private addresses or other information that could identify individuals.</li>
<li>Do not import data from sources whose licence or terms do not allow it. Record the permission you rely on, as in <code>docs/licences/</code>, before an import runs.</li>
<li>Share-alike data (ODbL, CC BY-SA) keeps its licence. Do not mix it into records in a way that hides where it came from.</li>
</ul>

<h2 id="accessibility-and-inclusive-language">Accessibility and inclusive language</h2>
<ul>
<li>New UI must be keyboard-accessible and work with screen readers.</li>
<li>Use inclusive, gender-neutral language in code, comments and UI text.</li>
</ul>

<h2 id="questions">Questions</h2>
<p>Ask in GitHub Discussions or through the <a href="/contact">Contact page</a>.</p>

<p>This text is also published as <a href="https://github.com/tmaeder/queer-guide-hub/blob/main/CONTRIBUTING.md">CONTRIBUTING.md</a> in the public repository.</p>
$DOC$,
   'published', 'public', now(), now())
on conflict (slug) do nothing;

do $verify$
declare
  v_slug text;
begin
  foreach v_slug in array array['code-licence', 'data-licence', 'trademarks', 'code-of-conduct', 'security-policy', 'governance', 'contributing'] loop
    if not exists (select 1 from public.cms_pages
                    where slug = v_slug and workflow_state = 'published'
                      and visibility_level = 'public' and parent_slug = 'legal') then
      raise exception 'legal page % is missing, unpublished or not under /legal', v_slug;
    end if;
  end loop;
end
$verify$;
