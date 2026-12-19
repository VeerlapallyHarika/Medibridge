package com.medibridge.assistant.agent;

import java.util.List;

/**
 * Curated, traceable medical knowledge source. URLs must point to real authoritative pages.
 */
public record KnowledgeSource(String name, String url, String publisher, String topic) {
    public KnowledgeSource {
        name = name == null ? "" : name;
        url = url == null ? "" : url;
        publisher = publisher == null ? "" : publisher;
        topic = topic == null ? "" : topic;
    }

    public static List<KnowledgeSource> curated() {
        return List.of(
                new KnowledgeSource("Chest pain", "https://medlineplus.gov/chestpain.html", "MedlinePlus / National Library of Medicine", "chest pain"),
                new KnowledgeSource("Breathing problems", "https://medlineplus.gov/breathingproblems.html", "MedlinePlus / National Library of Medicine", "breathing"),
                new KnowledgeSource("Headache", "https://medlineplus.gov/headache.html", "MedlinePlus / National Library of Medicine", "headache"),
                new KnowledgeSource("Fever", "https://medlineplus.gov/fever.html", "MedlinePlus / National Library of Medicine", "fever"),
                new KnowledgeSource("Abdominal pain", "https://medlineplus.gov/abdominalpain.html", "MedlinePlus / National Library of Medicine", "abdominal pain"),
                new KnowledgeSource("Nausea and vomiting", "https://medlineplus.gov/nauseaandvomiting.html", "MedlinePlus / National Library of Medicine", "nausea"),
                new KnowledgeSource("Diabetes", "https://medlineplus.gov/diabetes.html", "MedlinePlus / National Library of Medicine", "diabetes"),
                new KnowledgeSource("High blood pressure", "https://medlineplus.gov/highbloodpressure.html", "MedlinePlus / National Library of Medicine", "blood pressure"),
                new KnowledgeSource("Cholesterol", "https://medlineplus.gov/cholesterol.html", "MedlinePlus / National Library of Medicine", "cholesterol"),
                new KnowledgeSource("Blood tests", "https://medlineplus.gov/laboratorytests.html", "MedlinePlus / National Library of Medicine", "lab results"),
                new KnowledgeSource("Understanding lab test results", "https://medlineplus.gov/lab-tests/how-to-understand-your-lab-results/", "MedlinePlus / National Library of Medicine", "lab results"),
                new KnowledgeSource("Complete blood count (CBC)", "https://medlineplus.gov/lab-tests/complete-blood-count-cbc/", "MedlinePlus / National Library of Medicine", "cbc blood count"),
                new KnowledgeSource("Anemia", "https://medlineplus.gov/anemia.html", "MedlinePlus / National Library of Medicine", "anemia hemoglobin"),
                new KnowledgeSource("Thyroid tests", "https://medlineplus.gov/lab-tests/thyroid-tests/", "MedlinePlus / National Library of Medicine", "thyroid tsh"),
                new KnowledgeSource("Blood glucose test", "https://medlineplus.gov/lab-tests/blood-glucose-test/", "MedlinePlus / National Library of Medicine", "glucose sugar"),
                new KnowledgeSource("HbA1c test", "https://medlineplus.gov/lab-tests/hemoglobin-a1c-hba1c-test/", "MedlinePlus / National Library of Medicine", "hba1c a1c diabetes"),
                new KnowledgeSource("Lipid panel", "https://medlineplus.gov/lab-tests/cholesterol-levels/", "MedlinePlus / National Library of Medicine", "lipid cholesterol ldl hdl"),
                new KnowledgeSource("Kidney tests", "https://medlineplus.gov/lab-tests/kidney-function-tests/", "MedlinePlus / National Library of Medicine", "kidney creatinine"),
                new KnowledgeSource("Liver function tests", "https://medlineplus.gov/lab-tests/liver-function-tests/", "MedlinePlus / National Library of Medicine", "liver alt ast"),
                new KnowledgeSource("Urinalysis", "https://medlineplus.gov/lab-tests/urinalysis/", "MedlinePlus / National Library of Medicine", "urine urinalysis"),
                new KnowledgeSource("COVID-19", "https://www.cdc.gov/covid/index.html", "Centers for Disease Control and Prevention (CDC)", "covid"),
                new KnowledgeSource("Flu (influenza)", "https://www.cdc.gov/flu/index.htm", "Centers for Disease Control and Prevention (CDC)", "flu influenza"),
                new KnowledgeSource("Mental health", "https://medlineplus.gov/mentalhealth.html", "MedlinePlus / National Library of Medicine", "mental health anxiety depression"),
                new KnowledgeSource("Healthy diet", "https://www.who.int/news-room/fact-sheets/detail/healthy-diet", "World Health Organization (WHO)", "diet nutrition healthy food"),
                new KnowledgeSource("Physical activity", "https://www.who.int/news-room/fact-sheets/detail/physical-activity", "World Health Organization (WHO)", "exercise physical activity"),
                new KnowledgeSource("Sleep", "https://medlineplus.gov/healthysleep.html", "MedlinePlus / National Library of Medicine", "sleep insomnia"),
                new KnowledgeSource("Stress", "https://medlineplus.gov/stress.html", "MedlinePlus / National Library of Medicine", "stress"),
                new KnowledgeSource("First aid", "https://medlineplus.gov/firstaid.html", "MedlinePlus / National Library of Medicine", "first aid injury"),
                new KnowledgeSource("When to use emergency services (UK guidance)", "https://www.nhs.uk/nhs-services/urgent-and-emergency-care-services/when-to-call-999/", "NHS", "emergency 999 urgent"),
                new KnowledgeSource("Medicines information", "https://medlineplus.gov/druginformation.html", "MedlinePlus / National Library of Medicine", "medication medicine drug")
        );
    }
}
