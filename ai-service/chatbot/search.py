"""Finds the parts of wiki pages that fit a question best, with TF-IDF."""
import re

from sklearn.feature_extraction.text import TfidfVectorizer


def split(page: dict) -> list[dict]:
    """Cuts a page at its headings. The heading stays with its text."""
    parts = []
    for block in re.split(r"(?m)^(?=#{1,6}\s)", page["body"]):
        text = re.sub(r"(?m)^#{1,6}\s*", "", block).strip()
        for start in range(0, len(text), 1500):
            parts.append({"page_id": page["page_id"], "title": page["title"], "text": text[start:start + 1500]})
    return parts


def find(question: str, pages: list[dict], limit: int = 5) -> list[dict]:
    parts = [part for page in pages for part in split(page) if part["text"]]
    if not parts:
        return []
    # Pieces of words are compared as well, so "cancelling" still finds "cancellation".
    vectorizer = TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), sublinear_tf=True)
    try:
        matrix = vectorizer.fit_transform(f"{p['title']} {p['text']}" for p in parts)
    except ValueError:
        return []
    words = " ".join(w for w in re.findall(r"\w+", question.lower()) if w not in STOP)
    scores = (matrix @ vectorizer.transform([words or question]).T).toarray().ravel()
    best = sorted(range(len(parts)), key=lambda i: -scores[i])[:limit]
    return [parts[i] for i in best if scores[i] >= 0.06]


STOP = set("a an and are be can do does for from how i in is it long many me much of on or our should that the their they this to we what when where which who why will with you".split())
