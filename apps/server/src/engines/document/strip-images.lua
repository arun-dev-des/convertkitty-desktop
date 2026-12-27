-- Used when pandoc writes DOCX or ODT: the writer would fetch every picture the document points at, from the file system or the network.
-- A picture that is inside the document itself (a data: address) is kept; every other one is replaced by its description, so nothing is read.
function Image(el)
  if string.sub(el.src, 1, 5) == "data:" then
    return el
  end
  return el.caption
end
