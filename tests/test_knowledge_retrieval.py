import json
import os
import tempfile
import unittest

knowledge_fixture = {
    "system_prompt": "Answer using the supplied knowledge.",
    "agency": {"name": "Nexora", "contact": {"email": "hello@nexora.demo"}},
    "services": [
        {
            "id": "website-development",
            "name": "Website Development",
            "description": "Business website design and development.",
            "price_inr": {"min": 15000, "max": 80000},
        },
        {
            "id": "mobile-app-development",
            "name": "Mobile App Development",
            "description": "Custom Android and iOS applications.",
            "price_inr": {"min": 50000, "max": 250000},
        },
    ],
    "portfolio": [
        {
            "name": "BrewCraft",
            "category": "Cafe website and branding",
            "description": "A sample cafe website project.",
        }
    ],
    "faqs": [
        {
            "question": "Do you develop websites for small businesses?",
            "answer": "Yes, website projects start at INR 15,000.",
        }
    ],
    "policies": {"quotation": "A final quotation depends on project scope."},
}

with tempfile.NamedTemporaryFile(
    mode="w", encoding="utf-8", suffix=".json", delete=False
) as fixture_file:
    json.dump(knowledge_fixture, fixture_file)
    fixture_path = fixture_file.name

previous_knowledge_path = os.environ.get("KNOWLEDGE_BASE_PATH")
os.environ["KNOWLEDGE_BASE_PATH"] = fixture_path
try:
    from app import retrieve_knowledge
finally:
    os.unlink(fixture_path)
    if previous_knowledge_path is None:
        os.environ.pop("KNOWLEDGE_BASE_PATH", None)
    else:
        os.environ["KNOWLEDGE_BASE_PATH"] = previous_knowledge_path


class KnowledgeRetrievalTests(unittest.TestCase):
    def test_website_pricing_returns_relevant_service_and_faq(self) -> None:
        documents = retrieve_knowledge("What is the website pricing?")
        document_ids = {document["id"] for document in documents}

        self.assertIn("service:website-development", document_ids)
        self.assertNotIn("service:mobile-app-development", document_ids)
        self.assertNotIn("portfolio:brewcraft", document_ids)
        self.assertTrue(any(document["id"].startswith("faq:") for document in documents))

    def test_portfolio_query_returns_portfolio_examples(self) -> None:
        documents = retrieve_knowledge("Show me portfolio projects")

        self.assertTrue(documents)
        self.assertTrue(
            all(document["id"].startswith("portfolio:") for document in documents)
        )

    def test_greeting_does_not_attach_unrelated_business_facts(self) -> None:
        self.assertEqual(retrieve_knowledge("Hello, how are you?"), [])


if __name__ == "__main__":
    unittest.main()
