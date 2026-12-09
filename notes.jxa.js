// Executed only by /usr/bin/osascript, not by Node. Input is JSON on stdin.
ObjC.import('Foundation');
var trashNames = ['Recently Deleted'];

function loadTrashNames() {
  // Notes exposes no trash flag. Use Apple's translations, including per-app languages.
  var path = '/System/Library/PrivateFrameworks/NotesShared.framework/Resources/Localizable.loctable';
  var table = $.NSDictionary.dictionaryWithContentsOfFile(path);
  if (!table || table.isNil()) fail('UNSUPPORTED');
  var translations = ObjC.deepUnwrap(table);
  if (!translations || typeof translations !== 'object') fail('UNSUPPORTED');
  var names = [];
  Object.keys(translations).forEach(function (locale) {
    var name = translations[locale] && translations[locale]['Recently Deleted'];
    if (typeof name === 'string' && name.trim()) names.push(name);
  });
  if (!names.length) fail('UNSUPPORTED');
  trashNames = trashNames.concat(names);
}

function isTrash(folder) { return trashNames.indexOf(folder.name()) !== -1; }

function fail(code) { throw new Error(code); }

function escapeHTML(value) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function noteHTML(title, text) {
  var lines = text.replace(/\r\n?/g, '\n').split('\n');
  var html = '<div><b>' + escapeHTML(title) + '</b></div>' + lines.map(function (line) {
    return '<div>' + (escapeHTML(line) || '<br>') + '</div>';
  }).join('');
  if (html.length > 1000000) fail('TOO_LARGE');
  return html;
}

function writtenNote(note, id) {
  try { return snapshot(note); }
  catch (_) { return { id: id, written: true, needs_read: true }; }
}

function snapshot(note) {
  if (isTrash(note.container())) fail('TRASH');
  if (note.passwordProtected()) fail('LOCKED');
  var html = note.body();
  var text = note.plaintext();
  if (text.length > 200000 || html.length > 1000000) fail('TOO_LARGE');
  return {
    id: note.id(), title: note.name(), text: text, html: html,
    folder_id: note.container().id(),
    modified_at: note.modificationDate().toISOString(),
    attachment_count: note.attachments.length,
  };
}

function lookup(collection, id) {
  var target = collection.byId(id);
  if (!target.exists()) fail('NOT_FOUND');
  return target;
}

function dispatch(app, request) {
  var operation = request.operation;
  if (operation === 'list_folders') {
    // Application.folders includes nested folders in the Notes scripting API.
    return app.folders().filter(function (folder) { return !isTrash(folder); }).map(function (folder) {
      var parent = folder.container();
      var depth = 0;
      while (parent.container && depth++ < 100) {
        try { parent = parent.container(); } catch (_) { break; }
      }
      return { id: folder.id(), name: folder.name(), account: parent.name() };
    });
  }
  if (operation === 'list_notes') {
    var scope = request.folder_id ? lookup(app.folders, request.folder_id) : app;
    if (request.folder_id && isTrash(scope)) fail('TRASH');
    var collection = scope.notes;
    var candidates = request.query ? collection.whose({ name: { _contains: request.query } }) : collection;
    var count = candidates.length;
    var items = [];
    var i = request.offset;
    for (; i < count && items.length < request.limit; i++) {
      var item = candidates[i];
      if (isTrash(item.container()) || item.passwordProtected()) continue;
      items.push({ id: item.id(), title: item.name(), folder_id: item.container().id(),
        modified_at: item.modificationDate().toISOString(), locked: item.passwordProtected() });
    }
    return { notes: items, next_offset: i < count ? i : null };
  }
  if (operation === 'create_note') {
    if (app.accounts.length === 0) fail('NO_ACCOUNT');
    var folder = request.folder_id ? lookup(app.folders, request.folder_id) : app.defaultAccount().defaultFolder();
    if (isTrash(folder)) fail('TRASH');
    var created = app.Note({ body: noteHTML(request.title, request.text) });
    folder.notes.push(created);
    return writtenNote(created, created.id());
  }
  if (['read_note', 'update_note', 'delete_note'].indexOf(operation) === -1) fail('FAILED');
  var note = lookup(app.notes, request.id);
  var current = snapshot(note);
  if (operation === 'read_note') return current;
  // Recheck immediately before mutation, after the server's revision check.
  if (request.expected_html !== current.html || request.expected_modified_at !== current.modified_at ||
      request.expected_title !== current.title || request.expected_attachments !== current.attachment_count) fail('CHANGED');
  if (operation === 'delete_note') {
    app.delete(note);
    return { deleted: true, id: request.id };
  }
  if (current.attachment_count > 0) fail('ATTACHMENTS');
  note.body = noteHTML(request.title === undefined ? current.title : request.title, request.text);
  return writtenNote(note, request.id);
}

function run() {
  try {
    var bytes = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile;
    var input = ObjC.unwrap($.NSString.alloc.initWithDataEncoding(bytes, $.NSUTF8StringEncoding));
    var request = JSON.parse(input);
    loadTrashNames();
    return JSON.stringify({ ok: true, value: dispatch(Application('com.apple.Notes'), request) });
  } catch (error) {
    var known = ['NOT_FOUND', 'LOCKED', 'TRASH', 'CHANGED', 'ATTACHMENTS', 'TOO_LARGE', 'NO_ACCOUNT', 'UNSUPPORTED'];
    var code = known.indexOf(error.message) !== -1 ? error.message :
      (/1743|not authorized|not permitted/i.test(String(error)) ? 'DENIED' : 'FAILED');
    return JSON.stringify({ ok: false, error: code });
  }
}
